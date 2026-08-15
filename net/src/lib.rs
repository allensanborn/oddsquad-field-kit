//! iroh-gossip transport for the Odd Squad squad roster.
//!
//! This is deliberately thin. The roster is a CRDT, so the transport needs no
//! ordering, no delivery guarantee, no dedup and no conflict handling — it
//! only has to move an opaque string between phones and hand whatever arrives
//! to JavaScript. Gossip's at-least-once, unordered delivery is exactly the
//! contract a CRDT is happy with, so there is no reconciliation logic here at
//! all: every received payload is passed straight through to `importRoster`.
//!
//! Messages are unsigned on purpose. The payload is a party leaderboard, and
//! anyone who wants to inflate their score can already edit localStorage. The
//! chat example this is modelled on signs messages because it attributes text
//! to a nickname; a roster is keyed by badge and merged, so signing would add
//! bytes and a key-management story to protect nothing.
//!
//! Browsers cannot send UDP from the sandbox, so iroh runs relay-only here.
//! Traffic is still end-to-end encrypted; n0's public relays can forward the
//! bytes but not read them.

use anyhow::Result;
use iroh::{
    EndpointAddr, EndpointId, TransportAddr, address_lookup::memory::MemoryLookup,
    protocol::Router,
};
use iroh_gossip::{
    api::{Event as GossipEvent, GossipSender},
    net::{GOSSIP_ALPN, Gossip},
    proto::TopicId,
};
use iroh_tickets::Ticket;
use n0_future::StreamExt;
use serde::{Deserialize, Serialize};
use tracing::level_filters::LevelFilter;
use tracing_subscriber_wasm::MakeConsoleWriter;
use wasm_bindgen::{JsError, JsValue, prelude::wasm_bindgen};
use wasm_streams::ReadableStream;

#[wasm_bindgen(start)]
fn start() {
    console_error_panic_hook::set_once();
    tracing_subscriber::fmt()
        .with_max_level(LevelFilter::WARN)
        .with_writer(MakeConsoleWriter::default().map_trace_level_to(tracing::Level::DEBUG))
        // Browsers have no clock source for the default timer; omitting it
        // avoids a runtime panic.
        .without_time()
        .with_ansi(false)
        .init();
}

/// Everything another phone needs in order to find this party: which gossip
/// topic to join, and how to reach at least one endpoint already in it.
///
/// This carries full `EndpointAddr`s, not bare `EndpointId`s. An id alone
/// would make the joining phone resolve it through DNS/pkarr discovery
/// first, and if that lookup has not landed yet the dial fails outright with
/// "No addressing information available" — which is exactly what happened
/// the first time this was wired up. Shipping the relay URL in the ticket
/// removes the lookup from the critical path entirely.
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct SquadTicket {
    pub topic_id: TopicId,
    pub bootstrap: Vec<EndpointAddr>,
}

impl SquadTicket {
    fn new_random() -> Self {
        Self {
            topic_id: TopicId::from_bytes(rand::random()),
            bootstrap: Vec::new(),
        }
    }
}

/// Browsers cannot use direct IP addresses, so carrying them would only pad
/// out a ticket that wants to fit in a QR code.
fn relay_only(addr: &EndpointAddr) -> EndpointAddr {
    EndpointAddr {
        id: addr.id,
        addrs: addr
            .addrs
            .iter()
            .filter(|a| matches!(a, TransportAddr::Relay(_)))
            .cloned()
            .collect(),
    }
}

impl Ticket for SquadTicket {
    const KIND: &'static str = "squad";

    fn encode_bytes(&self) -> Vec<u8> {
        postcard::to_stdvec(&self).expect("ticket is always serialisable")
    }

    fn decode_bytes(bytes: &[u8]) -> Result<Self, iroh_tickets::ParseError> {
        Ok(postcard::from_bytes(bytes)?)
    }
}

/// What JavaScript sees on the event stream.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum SquadEvent {
    /// A roster arrived. `text` goes straight to `importRoster`.
    #[serde(rename_all = "camelCase")]
    Roster { from: String, text: String },
    #[serde(rename_all = "camelCase")]
    NeighborUp { endpoint_id: String },
    #[serde(rename_all = "camelCase")]
    NeighborDown { endpoint_id: String },
    /// We fell behind the topic. Harmless: the next roster we receive is a
    /// full snapshot, and merging is idempotent.
    Lagged,
}

/// A running iroh endpoint with gossip mounted on it.
#[wasm_bindgen]
pub struct SquadNode {
    router: Router,
    gossip: Gossip,
    /// Addressing information lifted straight out of join tickets, so a peer
    /// is dialable the moment we have its ticket.
    lookup: MemoryLookup,
}

#[wasm_bindgen]
impl SquadNode {
    /// Binds an endpoint and spawns gossip. Relay-only in the browser.
    pub async fn spawn() -> Result<SquadNode, JsError> {
        let lookup = MemoryLookup::default();
        let endpoint = iroh::Endpoint::builder(iroh::endpoint::presets::N0)
            .address_lookup(lookup.clone())
            .alpns(vec![GOSSIP_ALPN.to_vec()])
            .bind()
            .await
            .map_err(to_js_err)?;

        let gossip = Gossip::builder().spawn(endpoint.clone());
        let router = Router::builder(endpoint)
            .accept(GOSSIP_ALPN, gossip.clone())
            .spawn();

        Ok(SquadNode {
            router,
            gossip,
            lookup,
        })
    }

    #[wasm_bindgen(js_name = endpointId)]
    pub fn endpoint_id(&self) -> String {
        self.router.endpoint().id().to_string()
    }

    /// Opens a brand new squad channel. This is the host.
    pub async fn create(&self) -> Result<SquadChannel, JsError> {
        self.join_inner(SquadTicket::new_random()).await
    }

    /// Joins an existing squad channel from a ticket string.
    pub async fn join(&self, ticket: String) -> Result<SquadChannel, JsError> {
        let ticket = SquadTicket::decode_string(ticket.trim()).map_err(to_js_err)?;
        self.join_inner(ticket).await
    }

    async fn join_inner(&self, ticket: SquadTicket) -> Result<SquadChannel, JsError> {
        let topic_id = ticket.topic_id;

        // Teach the endpoint how to reach each bootstrap peer BEFORE asking
        // gossip to dial it, otherwise the dial races a discovery lookup that
        // may never complete.
        for addr in &ticket.bootstrap {
            self.lookup.add_endpoint_info(addr.clone());
        }
        let bootstrap: Vec<EndpointId> = ticket.bootstrap.iter().map(|a| a.id).collect();

        // A ticket is useless until we ourselves have a relay to be reached
        // on, and `addr()` only reports one once the endpoint is online.
        self.router.endpoint().online().await;

        let topic = self
            .gossip
            .subscribe(topic_id, bootstrap)
            .await
            .map_err(to_js_err)?;
        let (sender, receiver) = topic.split();

        let stream = receiver.map(|event| {
            event
                .map_err(|err| JsValue::from(&err.to_string()))
                .map(|event| {
                    let mapped = match event {
                        GossipEvent::Received(msg) => SquadEvent::Roster {
                            from: msg.delivered_from.to_string(),
                            // A roster is UTF-8 text; anything else is not ours.
                            text: String::from_utf8_lossy(&msg.content).into_owned(),
                        },
                        GossipEvent::NeighborUp(id) => SquadEvent::NeighborUp {
                            endpoint_id: id.to_string(),
                        },
                        GossipEvent::NeighborDown(id) => SquadEvent::NeighborDown {
                            endpoint_id: id.to_string(),
                        },
                        GossipEvent::Lagged => SquadEvent::Lagged,
                    };
                    serde_wasm_bindgen::to_value(&mapped)
                        .expect("event is always serialisable")
                })
        });

        Ok(SquadChannel {
            topic_id,
            me: relay_only(&self.router.endpoint().addr()),
            bootstrap: ticket.bootstrap,
            sender: SquadSender(sender),
            receiver: ReadableStream::from_stream(stream).into_raw(),
        })
    }

    pub async fn shutdown(&self) {
        let _ = self.router.shutdown().await;
        self.router.endpoint().close().await;
    }
}

type ChannelReceiver = wasm_streams::readable::sys::ReadableStream;

#[wasm_bindgen]
pub struct SquadChannel {
    topic_id: TopicId,
    me: EndpointAddr,
    bootstrap: Vec<EndpointAddr>,
    sender: SquadSender,
    receiver: ChannelReceiver,
}

#[wasm_bindgen]
impl SquadChannel {
    #[wasm_bindgen(getter)]
    pub fn sender(&self) -> SquadSender {
        self.sender.clone()
    }

    /// A `ReadableStream` of `SquadEvent` objects.
    #[wasm_bindgen(getter)]
    pub fn receiver(&self) -> ChannelReceiver {
        self.receiver.clone()
    }

    /// A ticket others can join with. Includes us as a bootstrap endpoint, so
    /// the phone that hands out the ticket is reachable from it.
    pub fn ticket(&self) -> Result<String, JsError> {
        // Put ourselves first: we are definitely reachable and definitely on
        // the topic, which is more than can be said for anyone we inherited
        // from the ticket we joined with.
        let mut bootstrap = vec![self.me.clone()];
        for addr in &self.bootstrap {
            if addr.id != self.me.id {
                bootstrap.push(addr.clone());
            }
        }
        Ok(SquadTicket {
            topic_id: self.topic_id,
            bootstrap,
        }
        .encode_string())
    }
}

#[wasm_bindgen]
#[derive(Clone)]
pub struct SquadSender(GossipSender);

#[wasm_bindgen]
impl SquadSender {
    /// Broadcasts a roster blob to everyone on the topic.
    pub async fn broadcast(&self, text: String) -> Result<(), JsError> {
        self.0
            .broadcast(text.into_bytes().into())
            .await
            .map_err(to_js_err)?;
        Ok(())
    }
}

fn to_js_err(err: impl Into<anyhow::Error>) -> JsError {
    JsError::new(&err.into().to_string())
}

//! Keeping the page on the Hub: the decisions, a Hub that moves, and a stand-in that speaks Cast.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use hubmods::cast::{DASHCAST, Hub, Record, Showing};
use hubmods::keeper::{HubState, Keeper, Lost, Network, Pace, Plan, Remote, Step};
use hubmods::models::Model;
use hubmods::page::HubPage;
use hubmods::screens::Screens;
use hubmods::settings::Settings;
use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::mpsc::unbounded_channel;
use tokio::time::{sleep, timeout};

const CLOCK: Option<&str> = Some("E8C28D3C");
const PAGE: Option<&str> = Some(DASHCAST);
const VIDEO: Option<&str> = Some("YouTube");
const HUB: &str = "3083479e-0000-4000-8000-000000000001";
const OTHER: &str = "3083479e-0000-4000-8000-000000000002";

// ---- decisions

struct Told {
    plan: Plan,
    start: Instant,
}

impl Told {
    fn new() -> Self {
        Self { plan: Plan::default(), start: Instant::now() }
    }

    fn next(&mut self, now: u64, wanted: bool, app: Option<&str>, page: bool, hidden: u64) -> Option<Step> {
        self.plan.next(self.start + Duration::from_secs(now), wanted, app, page, Duration::from_secs(hidden))
    }
}

#[test]
fn opens_at_once_then_leaves_it_alone() {
    let mut plan = Told::new();
    assert_eq!(plan.next(0, true, CLOCK, false, 0), Some(Step::Open));
    assert_eq!(plan.next(2, true, CLOCK, false, 0), None);
    assert_eq!(plan.next(4, true, PAGE, false, 0), None);
    assert!((6..5000).step_by(2).all(|now| plan.next(now, true, PAGE, true, 0).is_none()));
}

#[test]
fn comes_back_after_another_app() {
    let mut plan = Told::new();
    plan.next(0, true, CLOCK, false, 0);
    plan.next(100, true, PAGE, true, 0);
    assert_eq!(plan.next(102, true, VIDEO, false, 0), None);
    assert_eq!(plan.next(900, true, VIDEO, false, 0), None);
    assert_eq!(plan.next(902, true, CLOCK, false, 0), None); // not at once: something may follow
    assert_eq!(plan.next(911, true, CLOCK, false, 0), Some(Step::Open));
}

#[test]
fn does_not_chime_all_the_time() {
    let mut plan = Told::new(); // the Hub throws the page out again and again
    let opened = (0..200).step_by(2).filter(|now| plan.next(*now, true, None, false, 0) == Some(Step::Open)).count();
    assert!(opened <= 5, "{opened}");
}

#[test]
fn dead_or_covered_page_is_closed_and_reopened() {
    let mut plan = Told::new();
    plan.next(0, true, CLOCK, false, 0);
    plan.next(10, true, PAGE, true, 0);
    assert_eq!(plan.next(40, true, PAGE, false, 0), None);
    assert_eq!(plan.next(52, true, PAGE, false, 0), Some(Step::Close));
    assert_eq!(plan.next(54, true, PAGE, false, 0), None);
    assert_eq!(plan.next(56, true, CLOCK, false, 0), Some(Step::Open));
    plan.next(60, true, PAGE, true, 0);
    assert_eq!(plan.next(80, true, PAGE, true, 20), None);
    assert_eq!(plan.next(92, true, PAGE, true, 32), Some(Step::Close));
}

#[test]
fn not_wanted() {
    let mut plan = Told::new();
    assert_eq!(plan.next(0, false, CLOCK, false, 0), None);
    assert_eq!(plan.next(2, true, CLOCK, false, 0), Some(Step::Open));
    assert_eq!(plan.next(8, false, PAGE, true, 0), Some(Step::Close));
    assert_eq!(plan.next(10, false, VIDEO, false, 0), None);
    assert_eq!(plan.next(12, true, CLOCK, false, 0), Some(Step::Open)); // asked for: no waiting
}

#[test]
fn page_left_from_before() {
    assert_eq!(Told::new().next(0, true, PAGE, true, 0), None);
    let mut plan = Told::new();
    assert_eq!(plan.next(0, true, PAGE, false, 0), None); // it may still connect
    assert_eq!(plan.next(4, true, PAGE, true, 0), None);
    let mut plan = Told::new();
    assert_eq!(plan.next(0, true, PAGE, false, 0), None);
    assert_eq!(plan.next(42, true, PAGE, false, 0), Some(Step::Close));
    assert_eq!(plan.next(44, true, CLOCK, false, 0), Some(Step::Open));
}

#[test]
fn looks_for_a_lost_hub_after_a_while_and_not_all_the_time() {
    let (mut lost, start) = (Lost::new(Lost::WAIT), Instant::now());
    let mut due = |now: u64, answers| lost.due(start + Duration::from_secs(now), answers);
    assert!(!due(0, true));
    assert_eq!((1..150).filter(|now| due(*now, false)).collect::<Vec<_>>(), [11, 71, 131]);
    due(150, true);
    assert_eq!((151..200).filter(|now| due(*now, false)).collect::<Vec<_>>(), [161]);
}

// ---- a Hub that moves

#[derive(Default)]
struct Street {
    /// Which device has which address.
    there: HashMap<&'static str, &'static str>,
    /// The Hubs somebody connected to, and how often each was opened.
    opened: Arc<Mutex<Vec<(String, usize)>>>,
}

struct Neighbour {
    host: String,
    answers: bool,
    opened: Arc<Mutex<Vec<(String, usize)>>>,
}

impl Remote for Neighbour {
    fn showing(&self) -> Option<Showing> {
        self.answers.then(|| Showing { app: CLOCK.map(String::from), ..Showing::default() })
    }
    fn open(&self, url: &str) {
        assert!(url.starts_with("http://127.0.0.") && url.ends_with(":8765/"), "{url}");
        self.opened.lock().unwrap().iter_mut().find(|(host, _)| *host == self.host).unwrap().1 += 1;
    }
    fn close(&self) {}
}

impl Network for Street {
    type Hub = Neighbour;
    fn connect(&self, host: &str) -> Neighbour {
        self.opened.lock().unwrap().push((host.into(), 0));
        Neighbour { host: host.into(), answers: self.there.contains_key(host), opened: self.opened.clone() }
    }
    async fn identify(&self, host: &str) -> Option<String> {
        self.there.get(host).map(|id| String::from(*id))
    }
    async fn locate(&self, id: &str) -> Option<String> {
        self.there.iter().find(|(_, each)| **each == id).map(|(host, _)| String::from(*host))
    }
}

/// Lets the keeper work until it opens the page. Returns the saved address and id, and what was opened.
async fn keep(host: &str, id: &str, there: &[(&'static str, &'static str)]) -> (String, String, Vec<(String, usize)>) {
    let folder = tempfile::tempdir().unwrap();
    let mut settings = Settings::load(folder.path());
    let hub = json!({"hub": {"host": host, "name": "Hub", "id": id}});
    settings.update(hub.as_object().unwrap().clone()).unwrap();
    let page = HubPage::new(
        Model::find("xl").unwrap(),
        (8, 4),
        settings.look(),
        Screens::new(vec![], |_| {}),
        unbounded_channel().0,
    );
    let network = Street { there: there.iter().copied().collect(), ..Street::default() };
    let pace = Pace { poll: Duration::from_millis(10), lost: Duration::from_millis(50) };
    let keeper = Keeper::new(Arc::new(Mutex::new(settings)), page, pace);
    assert_eq!(keeper.state(), HubState::None);
    let opening = async {
        // Its state says so only for a moment, which is easily missed.
        while network.opened.lock().unwrap().iter().all(|(_, times)| *times == 0) {
            sleep(Duration::from_millis(2)).await;
        }
    };
    tokio::select! {
        () = keeper.run(&network) => unreachable!("it never ends by itself"),
        done = timeout(Duration::from_secs(5), opening) => done.expect("the page to be opened"),
    }
    let saved = Settings::load(folder.path()).hub();
    assert_eq!(saved.name, "Hub");
    let opened = network.opened.lock().unwrap().clone();
    (saved.host, saved.id, opened)
}

fn opened(all: &[(&str, usize)]) -> Vec<(String, usize)> {
    all.iter().map(|(host, times)| (String::from(*host), *times)).collect()
}

#[tokio::test]
async fn learns_the_id() {
    let kept = keep("127.0.0.2", "", &[("127.0.0.2", HUB)]).await;
    assert_eq!(kept, ("127.0.0.2".into(), HUB.into(), opened(&[("127.0.0.2", 1)])));
}

#[tokio::test]
async fn follows_the_hub_to_a_new_address() {
    let kept = keep("127.0.0.2", HUB, &[("127.0.0.3", HUB)]).await;
    assert_eq!(kept, ("127.0.0.3".into(), HUB.into(), opened(&[("127.0.0.2", 0), ("127.0.0.3", 1)])));
}

#[tokio::test]
async fn leaves_another_device_alone() {
    let kept = keep("127.0.0.2", HUB, &[("127.0.0.2", OTHER), ("127.0.0.3", HUB)]).await;
    assert_eq!(kept, ("127.0.0.3".into(), HUB.into(), opened(&[("127.0.0.2", 0), ("127.0.0.3", 1)])));
}

// ---- a stand-in that speaks Cast

struct Stage(TcpStream);

impl Stage {
    async fn hear(&mut self) -> (String, String, Value) {
        let read = async {
            let length = self.0.read_u32().await.unwrap();
            let mut body = vec![0; length as usize];
            self.0.read_exact(&mut body).await.unwrap();
            let record = Record::decode(&body).unwrap();
            let space = record.space.rsplit('.').next().unwrap().into();
            (record.to, space, serde_json::from_str(&record.text).unwrap())
        };
        timeout(Duration::from_secs(5), read).await.expect("a message in time")
    }

    /// The next message that is no heartbeat.
    async fn order(&mut self) -> (String, String, Value) {
        loop {
            let heard = self.hear().await;
            if heard.1 != "heartbeat" {
                return heard;
            }
        }
    }

    async fn say(&mut self, space: &str, message: Value) {
        let record = Record {
            from: "receiver-0".into(),
            to: "sender-0".into(),
            space: format!("urn:x-cast:com.google.cast.{space}"),
            text: message.to_string(),
        };
        self.0.write_all(&record.encode()).await.unwrap();
    }

    async fn show(&mut self, answers: &Value, app: Option<(&str, &str)>) {
        let apps: Vec<_> = app
            .iter()
            .map(|(id, name)| json!({"appId": id, "displayName": name, "sessionId": "s1", "transportId": "t1"}))
            .collect();
        let status = json!({"type": "RECEIVER_STATUS", "requestId": answers, "status": {"applications": apps}});
        self.say("receiver", status).await;
    }

    /// Greeted and asked what it shows, as every connection starts.
    async fn greeted(&mut self) -> Value {
        let (to, space, hello) = self.order().await;
        assert_eq!((to.as_str(), space.as_str(), &hello["type"]), ("receiver-0", "connection", &json!("CONNECT")));
        let (_, space, question) = self.order().await;
        assert_eq!((space.as_str(), &question["type"]), ("receiver", &json!("GET_STATUS")));
        question["requestId"].clone()
    }
}

async fn wait_for(hub: &Hub, what: &str, wanted: impl Fn(Option<Showing>) -> bool) {
    let see = async {
        while !wanted(hub.showing()) {
            sleep(Duration::from_millis(2)).await;
        }
    };
    timeout(Duration::from_secs(5), see).await.unwrap_or_else(|_| panic!("waited in vain: {what}"));
}

#[tokio::test]
async fn opens_and_closes_the_page_on_a_hub() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let hub = Hub::with("127.0.0.1", port, false, Duration::from_millis(20));
    assert_eq!(hub.showing(), None);
    let mut stage = Stage(listener.accept().await.unwrap().0);
    let question = stage.greeted().await;
    stage.show(&question, Some(("E8C28D3C", "Backdrop"))).await;
    wait_for(&hub, "the clock", |showing| showing.is_some_and(|showing| showing.name == "Backdrop")).await;

    hub.open("http://pc/");
    let (_, _, launch) = stage.order().await;
    assert_eq!((&launch["type"], &launch["appId"]), (&json!("LAUNCH"), &json!(DASHCAST)));
    // It changes its mind once, which is worth another try.
    let sorry = json!({"type": "LAUNCH_ERROR", "requestId": launch["requestId"], "reason": "CANCELLED"});
    stage.say("receiver", sorry).await;
    let (_, _, launch) = stage.order().await;
    assert_eq!(launch["type"], "LAUNCH");
    stage.show(&json!(0), Some((DASHCAST, "DashCast"))).await; // news for everybody is no answer yet
    stage.show(&launch["requestId"], Some((DASHCAST, "DashCast"))).await;
    let (to, space, _) = stage.order().await;
    assert_eq!((to.as_str(), space.as_str()), ("t1", "connection")); // the app wants a greeting too
    let (to, space, load) = stage.order().await;
    assert_eq!((to.as_str(), space.as_str()), ("t1", "dashcast"));
    assert_eq!((&load["url"], &load["force"], &load["sessionId"]), (&json!("http://pc/"), &json!(true), &json!("s1")));

    hub.open("http://pc/2"); // the app runs already
    assert_eq!(stage.order().await.2["url"], "http://pc/2");
    stage.say("tp.heartbeat", json!({"type": "PING"})).await;
    while stage.hear().await.2["type"] != "PONG" {}
    hub.close();
    let (_, _, stop) = stage.order().await;
    assert_eq!((&stop["type"], &stop["sessionId"]), (&json!("STOP"), &json!("s1")));
    stage.show(&stop["requestId"], None).await;
    wait_for(&hub, "nothing", |showing| showing.is_some_and(|showing| showing.app.is_none())).await;
}

#[tokio::test]
async fn connects_again_and_lets_go_at_the_end() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let hub = Hub::with("127.0.0.1", port, false, Duration::from_millis(20));
    for goodbye in ["hang up", "close", "garbage"] {
        let mut stage = Stage(listener.accept().await.unwrap().0);
        let question = stage.greeted().await;
        stage.show(&question, None).await;
        wait_for(&hub, "the connection", |showing| showing.is_some()).await;
        match goodbye {
            "close" => stage.say("tp.connection", json!({"type": "CLOSE"})).await,
            "garbage" => stage.0.write_all(b"HTTP/1.1 400 Bad Request").await.unwrap(),
            _ => drop(stage),
        }
        wait_for(&hub, "its end", |showing| showing.is_none()).await;
    }
    let mut stage = Stage(listener.accept().await.unwrap().0);
    stage.greeted().await;
    drop(hub);
    let mut rest = vec![];
    timeout(Duration::from_secs(5), stage.0.read_to_end(&mut rest)).await.expect("the end").ok();
}

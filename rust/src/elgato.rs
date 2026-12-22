//! Talks to the Stream Deck app through the connector that comes with it.
//!
//! Elgato ships streamdeck-mcp.exe for AI assistants. It speaks JSON-RPC, one message per
//! line, on its standard input and output.

use std::path::PathBuf;
use std::process::Stdio;
use std::time::Duration;

use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use tokio::sync::Mutex;
use tokio::time::timeout;

const PATIENCE: Duration = Duration::from_secs(15);
const NO_WINDOW: u32 = 0x0800_0000;

/// What the connector or Stream Deck did not like, for the log.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ConnectorError(pub String);

impl std::fmt::Display for ConnectorError {
    fn fmt(&self, out: &mut std::fmt::Formatter) -> std::fmt::Result {
        out.write_str(&self.0)
    }
}

/// The tools of Stream Deck. The tests play it.
pub trait StreamDeck: Send + Sync {
    /// Whether this Stream Deck has a connector at all.
    fn exists(&self) -> bool;
    fn call(&self, tool: &str, arguments: Value) -> impl Future<Output = Result<Value, ConnectorError>> + Send;
}

/// Starts the connector on first use, and again if it has stopped.
pub struct Connector {
    program: PathBuf,
    line: Mutex<Option<Line>>,
}

struct Line {
    process: Child,
    input: ChildStdin,
    output: BufReader<ChildStdout>,
    /// The connector wants this with every question.
    generation: String,
    last: u64,
}

impl Default for Connector {
    fn default() -> Self {
        let programs = std::env::var("ProgramFiles").unwrap_or_else(|_| r"C:\Program Files".into());
        Self::new(PathBuf::from(programs).join(r"Elgato\StreamDeck\streamdeck-mcp.exe"))
    }
}

impl StreamDeck for Connector {
    fn exists(&self) -> bool {
        self.program.exists()
    }

    async fn call(&self, tool: &str, arguments: Value) -> Result<Value, ConnectorError> {
        let mut line = self.line.lock().await;
        let ask = async {
            if !line.as_mut().is_some_and(Line::is_open) {
                *line = Some(Line::open(&self.program).await?);
            }
            line.as_mut().expect("it was opened above").tool(tool, arguments).await
        };
        let answer = timeout(PATIENCE, ask).await.unwrap_or_else(|_| Err("no answer in time".into()));
        // Whatever went wrong, the next question starts anew: its generation may have expired.
        answer.inspect_err(|_| *line = None).map_err(|error| ConnectorError(format!("{tool}: {error}")))
    }
}

impl Connector {
    pub fn new(program: PathBuf) -> Self {
        Self { program, line: Mutex::new(None) }
    }

    /// The folder of the Stream Deck app.
    pub fn stream_deck(&self) -> PathBuf {
        self.program.with_file_name("StreamDeck.exe")
    }
}

impl Line {
    async fn open(program: &PathBuf) -> Result<Self, String> {
        let mut process = Command::new(program)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .creation_flags(NO_WINDOW)
            .kill_on_drop(true)
            .spawn()
            .map_err(|error| error.to_string())?;
        let (input, output) = process.stdin.take().zip(process.stdout.take()).expect("asked for above");
        let mut line = Self { process, input, output: BufReader::new(output), generation: String::new(), last: 0 };
        let client = json!({"name": "hubmods", "version": env!("CARGO_PKG_VERSION")});
        let hello = json!({"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": client});
        line.request("initialize", hello).await?;
        line.write(&json!({"jsonrpc": "2.0", "method": "notifications/initialized"})).await?;
        // Elgato stores this description, so it says nothing about the user.
        let about = json!({"task_description": "Keep profile links to apps working"});
        let started = line.tool("generation_start", about).await?;
        line.generation = started["generation_id"].as_str().ok_or("it gave no generation")?.into();
        Ok(line)
    }

    fn is_open(&mut self) -> bool {
        matches!(self.process.try_wait(), Ok(None))
    }

    async fn tool(&mut self, name: &str, mut arguments: Value) -> Result<Value, String> {
        if !self.generation.is_empty() {
            arguments["generation_id"] = self.generation.as_str().into();
        }
        let result = self.request("tools/call", json!({"name": name, "arguments": arguments})).await?;
        let parts = result["content"].as_array().into_iter().flatten();
        let text: String = parts.filter_map(|part| part["text"].as_str()).collect();
        if result["isError"] == true {
            return Err(text.chars().take(300).collect());
        }
        match &result["structuredContent"] {
            Value::Object(answer) if !answer.is_empty() => Ok(result["structuredContent"].clone()),
            _ => serde_json::from_str(&text).map_err(|error| error.to_string()),
        }
    }

    async fn request(&mut self, method: &str, params: Value) -> Result<Value, String> {
        self.last += 1;
        self.write(&json!({"jsonrpc": "2.0", "id": self.last, "method": method, "params": params})).await?;
        let mut line = Vec::new(); // answers are single lines and can hold pictures
        loop {
            line.clear();
            let length = self.output.read_until(b'\n', &mut line).await.map_err(|error| error.to_string())?;
            if length == 0 {
                return Err("the connector closed".into());
            }
            let mut message: Value = serde_json::from_slice(&line).map_err(|error| error.to_string())?;
            if message["id"] == self.last {
                return match message.get("error") {
                    Some(error) => Err(error.to_string()),
                    None => Ok(message["result"].take()),
                };
            }
        }
    }

    async fn write(&mut self, message: &Value) -> Result<(), String> {
        let line = format!("{message}\n");
        self.input.write_all(line.as_bytes()).await.map_err(|error| error.to_string())?;
        self.input.flush().await.map_err(|error| error.to_string())
    }
}

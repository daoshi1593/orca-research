//! Read-only Codex Cloud bridge. Never accept endpoints, shell commands or credentials on the wire.
//! Keep stdout strictly to the bridge response. No logging of account identifiers, tokens or bodies.
use codex_cloud_client as cloud;
use codex_http_client::{HttpClientFactory, OutboundProxyPolicy};
use codex_login::{AuthConfig, AuthCredentialsStoreMode, AuthKeyringBackendKind, AuthRouteConfig};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    io::{self, Read},
    path::PathBuf,
    time::Duration,
};
use uuid::Uuid;

type Result<T> = std::result::Result<T, &'static str>;
const ORIGIN: &str = "https://codex-cloud-backend.chatgpt.com";
const MAX_BYTES: usize = 30 * 1024 * 1024;
const PAGE_TARGET: usize = 4 * 1024 * 1024;
const MAX_CURSOR: usize = 8192;
const MAX_INPUT: u64 = 20 * 1024;

fn failure(code: &'static str) -> Value {
    let error = match code {
        "auth" => "Codex 登录已失效，请重新登录。",
        "account" => "账号或工作区已变化，请重新加载。",
        "permission" => "当前账号没有访问权限。",
        "network" => "无法连接云端，稍后可重试。",
        "timeout" => "读取云历史超时，请重试。",
        "thread" => "会话不存在或不可读取。",
        "limit" => "云历史超出安全读取限制。",
        _ => "此版本或当前账号配置暂不支持读取云历史。",
    };
    json!({"ok":false,"code":code,"error":error})
}
fn classify(err: cloud::Error) -> &'static str {
    match err {
        cloud::Error::InvalidCredentials => "auth",
        cloud::Error::Rpc(status) => match status.code {
            16 => "auth",
            7 => "permission",
            5 => "thread",
            4 => "timeout",
            8 => "limit",
            12 => "unsupported",
            _ => "network",
        },
        cloud::Error::Timeout => "timeout",
        cloud::Error::InvalidResponse | cloud::Error::UnsupportedResponse(_) => "unsupported",
        _ => "network",
    }
}
fn thread_id(text: &str) -> Result<String> {
    Uuid::parse_str(text)
        .map(|v| v.to_string())
        .map_err(|_| "thread")
}
fn identity(user: &str, account: &str) -> String {
    let mut h = Sha256::new();
    h.update(b"orca-research/cloud-reader/v1\0");
    h.update(user.as_bytes());
    h.update([0]);
    h.update(account.as_bytes());
    format!("{:x}", h.finalize())
}
fn login_config(factory: &HttpClientFactory) -> Result<AuthConfig> {
    let home = std::env::var_os("CODEX_HOME")
        .map(PathBuf::from)
        .or_else(|| {
            std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
                .map(|v| PathBuf::from(v).join(".codex"))
        })
        .filter(|p| p.is_absolute())
        .ok_or("auth")?;
    // A separate reader cannot enforce enterprise device or workspace policy. Fail closed.
    if codex_config::loader::has_local_managed_configuration(&home).map_err(|_| "permission")? {
        return Err("unsupported");
    }
    let cfg = match std::fs::read_to_string(home.join("config.toml")) {
        Ok(text) => toml::from_str::<toml::Table>(&text).map_err(|_| "unsupported")?,
        Err(e) if e.kind() == io::ErrorKind::NotFound => toml::Table::new(),
        _ => return Err("auth"),
    };
    if [
        "forced_login_method",
        "forced_chatgpt_workspace_id",
        "chatgpt_base_url",
        "chatgpt_backend_url",
        "config_server",
        "network",
    ]
    .iter()
    .any(|k| cfg.contains_key(*k))
    {
        return Err("unsupported");
    }
    let mode = match cfg
        .get("cli_auth_credentials_store")
        .and_then(|v| v.as_str())
        .unwrap_or("file")
    {
        "file" => AuthCredentialsStoreMode::File,
        "keyring" => AuthCredentialsStoreMode::Keyring,
        "auto" => AuthCredentialsStoreMode::Auto,
        _ => return Err("unsupported"),
    };
    let backend = match cfg
        .get("features")
        .and_then(|v| v.get("secret_auth_storage"))
        .and_then(|v| v.as_bool())
    {
        Some(true) => AuthKeyringBackendKind::Secrets,
        Some(false) => AuthKeyringBackendKind::Direct,
        None => Default::default(),
    };
    Ok(AuthConfig {
        codex_home: home,
        auth_credentials_store_mode: mode,
        keyring_backend_kind: backend,
        forced_login_method: None,
        forced_chatgpt_workspace_id: None,
        chatgpt_base_url: None,
        managed_auth_policy: Default::default(),
        auth_route_config: AuthRouteConfig::from_http_client_factory(factory.clone()),
    })
}
async fn login(factory: &HttpClientFactory) -> Result<(String, cloud::Client)> {
    let config = login_config(factory)?;
    let auth = config
        .load_auth(false)
        .await
        .map_err(|_| "auth")?
        .ok_or("auth")?;
    if !config.allows_auth(&auth) || !auth.is_chatgpt_auth() || auth.is_fedramp_account() {
        return Err("permission");
    }
    if auth.is_workspace_account() {
        return Err("unsupported");
    }
    let account = auth
        .get_account_id()
        .filter(|v| !v.is_empty())
        .ok_or("account")?;
    let user = auth
        .get_chatgpt_user_id()
        .filter(|v| !v.is_empty())
        .ok_or("account")?;
    let key = identity(&user, &account);
    let token = auth.get_token().map_err(|_| "auth")?;
    let credentials = cloud::Credentials::new(&token, &account).map_err(|_| "auth")?;
    Ok((
        key,
        cloud::Client::new(factory, ORIGIN, credentials).map_err(classify)?,
    ))
}
#[derive(Default)]
struct Pages {
    seen: HashSet<String>,
    used: usize,
}
impl Pages {
    fn next(&mut self, cursor: Option<String>) -> Result<Option<String>> {
        if let Some(token) = cursor.as_ref() {
            if token.is_empty() || token.len() > MAX_CURSOR || !self.seen.insert(token.clone()) {
                return Err("unsupported");
            }
            self.add(token.len() + 32)?;
        }
        Ok(cursor)
    }
    fn add(&mut self, size: usize) -> Result<()> {
        self.used = self.used.checked_add(size).ok_or("limit")?;
        if self.used > MAX_BYTES {
            return Err("limit");
        }
        Ok(())
    }
}
struct IndexPage {
    rows: Vec<(String, String, i64)>,
    next: Option<String>,
}
struct MessagePage {
    thread: String,
    items: Vec<(String, cloud::ItemSummary)>,
    next: Option<String>,
}
trait Source {
    async fn index(&self, query: &cloud::ThreadListQuery) -> Result<IndexPage>;
    async fn messages(&self, query: &cloud::ListItemsRequest) -> Result<MessagePage>;
}
impl Source for cloud::Client {
    async fn index(&self, query: &cloud::ThreadListQuery) -> Result<IndexPage> {
        let page = self.list_threads(query).await.map_err(classify)?;
        Ok(IndexPage {
            rows: page
                .data
                .into_iter()
                .map(|thread| {
                    let title = thread
                        .name
                        .filter(|s| !s.trim().is_empty())
                        .unwrap_or(thread.preview);
                    (thread.id, title, thread.updated_at)
                })
                .collect(),
            next: page.next_cursor,
        })
    }
    async fn messages(&self, query: &cloud::ListItemsRequest) -> Result<MessagePage> {
        let page = self.list_items(query).await.map_err(classify)?;
        Ok(MessagePage {
            thread: page.thread_id,
            items: page
                .data
                .into_iter()
                .filter_map(|item| item.summary.map(|v| (item.turn_id, v)))
                .collect(),
            next: page.next_cursor,
        })
    }
}
type Titles = HashMap<String, (i64, String)>;

fn collect_titles(rows: &mut Titles, pages: &mut Pages, page: IndexPage) -> Result<Option<String>> {
    for (raw, title, updated) in page.rows {
        let id = thread_id(&raw)?;
        // Normalize a bounded prefix, even when the server supplies a very long preview.
        let mut words = title.split_whitespace();
        let label: String = words
            .next()
            .unwrap_or_default()
            .chars()
            .chain(words.flat_map(|word| std::iter::once(' ').chain(word.chars())))
            .take(256)
            .collect();
        pages.add(label.len() + 64)?;
        if rows.get(&id).is_none_or(|v| v.0 < updated) {
            rows.insert(id, (updated, label));
        }
    }
    pages.next(page.next)
}

fn index_reply(account: &str, rows: Titles) -> Value {
    let mut rows = rows.into_iter().collect::<Vec<_>>();
    rows.sort_by(|(a, (t, _)), (b, (u, _))| u.cmp(t).then(a.cmp(b)));
    let threads = rows
        .into_iter()
        .map(|(id, (ts, title))| {
            let updated = if ts < 10_000_000_000 {
                ts.saturating_mul(1000)
            } else {
                ts
            };
            json!({"id": id, "title": title, "updatedAt": updated})
        })
        .collect();
    let mut reply = json!({"ok": true, "account": account});
    reply["threads"] = Value::Array(threads);
    reply
}

async fn list(client: &impl Source, account: &str) -> Result<Value> {
    let mut rows = Titles::new();
    let mut pages = Pages::default();
    for archived in [false, true] {
        pages.seen.clear();
        let mut query = cloud::ThreadListQuery {
            limit: Some(50),
            archived,
            sort_key: cloud::ThreadSortKey::UpdatedAt,
            ..Default::default()
        };
        loop {
            let page = client.index(&query).await?;
            query.cursor = collect_titles(&mut rows, &mut pages, page)?;
            if query.cursor.is_none() {
                break;
            }
        }
    }
    Ok(index_reply(account, rows))
}
#[derive(Default)]
struct Transcript {
    seen: HashSet<(String, String)>,
    messages: Vec<Value>,
    pages: Pages,
}
impl Transcript {
    fn add(&mut self, turn: String, item: cloud::ItemSummary) -> Result<()> {
        let (id, role, text) = match item {
            cloud::ItemSummary::AgentMessage { id, text, .. } => (id, "assistant", text),
            cloud::ItemSummary::UserMessage { id, content, .. } => {
                let text = content
                    .into_iter()
                    .map(|input| match input {
                        cloud::UserMessageInput::Text { text, .. } => text,
                        cloud::UserMessageInput::Image { .. } => "[图片]".to_owned(),
                        cloud::UserMessageInput::Mention { name, .. } => format!("@{name}"),
                    })
                    .collect::<Vec<_>>()
                    .join("\n");
                (id, "user", text)
            }
            _ => return Ok(()),
        };
        if id.is_empty() || turn.is_empty() {
            return Err("unsupported");
        }
        if text.is_empty() || !self.seen.insert((turn.clone(), id.clone())) {
            return Ok(());
        }
        self.pages.add(text.len() + id.len() + turn.len() + 40)?;
        let mut row = json!({"id":format!("{turn}/{id}"),"role":role});
        row["text"] = Value::String(text);
        self.messages.push(row);
        Ok(())
    }

    fn collect(&mut self, id: &str, page: MessagePage) -> Result<Option<String>> {
        if thread_id(&page.thread)? != id {
            return Err("thread");
        }
        for (turn, summary) in page.items {
            self.add(turn, summary)?;
        }
        self.pages.next(page.next)
    }

    fn reply(self, account: &str, id: &str) -> Value {
        let mut reply = json!({"ok": true, "account": account, "thread": id});
        reply["messages"] = Value::Array(self.messages);
        reply
    }
}
async fn read(client: &impl Source, account: &str, id: &str) -> Result<Value> {
    let mut query = cloud::ListItemsRequest {
        thread_id: id.to_owned(),
        turn_id: None,
        page: cloud::HistoryQuery {
            limit: Some(50),
            order: cloud::HistoryOrder::Ascending,
            ..Default::default()
        },
    };
    let mut transcript = Transcript::default();
    loop {
        let page = client.messages(&query).await?;
        query.page.cursor = transcript.collect(id, page)?;
        if query.page.cursor.is_none() {
            break;
        }
    }
    Ok(transcript.reply(account, id))
}

// The current account and thread always come from login and the request. A
// continuation only carries an upstream cursor plus the list's archive flag.
// Its checksum detects accidental replay in a different scope, never grants
// access. Electron retains this wire value in the main process.
#[derive(Default)]
struct Position {
    archive: bool,
    cursor: Option<String>,
}
impl Position {
    fn encode(&self, account: &str, id: Option<&str>) -> String {
        let kind = if self.archive { "11" } else { "10" };
        let raw = self.cursor.as_deref().unwrap_or_default();
        let mut h = Sha256::new();
        h.update(b"orca-research/page/v1\0");
        h.update(account.as_bytes());
        h.update(id.unwrap_or("list").as_bytes());
        h.update(kind.as_bytes());
        h.update(raw.as_bytes());
        let mut encoded = format!("{kind}{:x}", h.finalize());
        const HEX: &[u8] = b"0123456789abcdef";
        for byte in raw.bytes() {
            encoded.push(HEX[(byte >> 4) as usize] as char);
            encoded.push(HEX[(byte & 15) as usize] as char);
        }
        encoded
    }

    fn parse(req: &Value, account: &str, id: Option<&str>) -> Result<Self> {
        let Some(value) = req.get("cursor") else {
            return Ok(Self::default());
        };
        if req["account"] != account {
            return Err("account");
        }
        let input = value.as_str().ok_or("unsupported")?;
        if !(66..=66 + MAX_CURSOR * 2).contains(&input.len())
            || input.len() % 2 != 0
            || !input.bytes().all(|b| b.is_ascii_hexdigit())
        {
            return Err("unsupported");
        }
        let archive = match &input[..2] {
            "10" if input.len() > 66 => false,
            "11" if id.is_none() => true,
            _ => return Err("unsupported"),
        };
        let mut raw = Vec::with_capacity((input.len() - 66) / 2);
        for i in (66..input.len()).step_by(2) {
            raw.push(u8::from_str_radix(&input[i..i + 2], 16).map_err(|_| "unsupported")?);
        }
        let cursor = if raw.is_empty() {
            None
        } else {
            Some(String::from_utf8(raw).map_err(|_| "unsupported")?)
        };
        let pos = Self { archive, cursor };
        if pos.encode(account, id) != input {
            return Err("unsupported");
        }
        Ok(pos)
    }
}

// Count actual JSON bytes, including string escaping, without allocating a
// second copy of large bodies. The CLI prints only a complete, validated frame.
struct Budget(usize);
impl io::Write for Budget {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        self.0 = self
            .0
            .checked_sub(buf.len())
            .ok_or(io::ErrorKind::FileTooLarge)?;
        Ok(buf.len())
    }
    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}
fn fits(value: &Value, bytes: usize) -> bool {
    serde_json::to_writer(Budget(bytes), value).is_ok()
}

async fn retry<T, Fut: std::future::Future<Output = Result<T>>>(
    mut operation: impl FnMut() -> Fut,
) -> Result<T> {
    for attempt in 0..=2 {
        let result = tokio::time::timeout(Duration::from_secs(24), operation())
            .await
            .unwrap_or(Err("timeout"));
        if attempt == 2 || !matches!(result, Err("network" | "timeout")) {
            return result;
        }
        let delay = if cfg!(test) { 1 } else { 300 << attempt };
        tokio::time::sleep(Duration::from_millis(delay)).await;
    }
    unreachable!()
}

// Process exactly one verified server page. Empty filtered pages with a
// continuation are legal. The caller must retain that cursor until success.
async fn page(
    client: &impl Source,
    account: &str,
    id: Option<&str>,
    position: Position,
) -> Result<Value> {
    let (mut reply, next) = if let Some(id) = id {
        let mut limit = 16;
        loop {
            let query = cloud::ListItemsRequest {
                thread_id: id.to_owned(),
                turn_id: None,
                page: cloud::HistoryQuery {
                    cursor: position.cursor.clone(),
                    limit: Some(limit),
                    order: cloud::HistoryOrder::Ascending,
                    ..Default::default()
                },
            };
            let raw = retry(|| client.messages(&query)).await?;
            let mut transcript = Transcript::default();
            let next = match transcript.collect(id, raw) {
                Err("limit") if limit > 1 => {
                    limit /= 2;
                    continue;
                }
                other => other?,
            };
            let reply = transcript.reply(account, id);
            // Re-read the same start cursor with a smaller limit. Do not
            // truncate or advance past any message in the rejected batch.
            if limit > 1 && !fits(&reply, PAGE_TARGET) {
                limit /= 2;
                continue;
            }
            break (reply, next);
        }
    } else {
        let query = cloud::ThreadListQuery {
            cursor: position.cursor.clone(),
            limit: Some(50),
            archived: position.archive,
            sort_key: cloud::ThreadSortKey::UpdatedAt,
            ..Default::default()
        };
        let raw = retry(|| client.index(&query)).await?;
        let mut rows = Titles::new();
        let next = collect_titles(&mut rows, &mut Pages::default(), raw)?;
        (index_reply(account, rows), next)
    };
    if next.is_some() && next == position.cursor {
        return Err("unsupported");
    }
    let resume = if next.is_some() {
        Some(Position {
            archive: position.archive,
            cursor: next,
        })
    } else if id.is_none() && !position.archive {
        Some(Position {
            archive: true,
            cursor: None,
        })
    } else {
        None
    };
    reply["nextCursor"] = resume
        .map(|p| Value::String(p.encode(account, id)))
        .unwrap_or(Value::Null);
    Ok(reply)
}

async fn operation(req: Value) -> Result<Value> {
    let id = match req["op"].as_str() {
        Some("list" | "account") => None,
        Some("read") => Some(thread_id(req["thread"].as_str().ok_or("thread")?)?),
        _ => return Err("unsupported"),
    };
    let paged = match req.get("page") {
        None if req.get("cursor").is_none() => false,
        Some(Value::Bool(true)) if req["op"] != "account" => true,
        _ => return Err("unsupported"),
    };
    let factory = HttpClientFactory::new(OutboundProxyPolicy::ReqwestDefault)
        .with_sensitive_header_protection();
    let (key, client) = login(&factory).await?;
    if !req["account"].is_null() && req["account"] != key {
        return Err("account");
    }
    if req["op"] == "account" {
        return Ok(json!({"ok":true,"account":key}));
    }
    let response = if paged {
        let position = Position::parse(&req, &key, id.as_deref())?;
        page(&client, &key, id.as_deref(), position).await
    } else if let Some(id) = id {
        read(&client, &key, &id).await
    } else {
        list(&client, &key).await
    };
    let (after, _) = login(&factory).await?;
    if after != key {
        return Err("account");
    }
    response
}
#[tokio::main(flavor = "current_thread")]
async fn main() {
    std::panic::set_hook(Box::new(|_| {}));
    let mut bytes = Vec::new();
    let request = io::stdin()
        .take(MAX_INPUT + 1)
        .read_to_end(&mut bytes)
        .ok()
        .filter(|len| *len <= MAX_INPUT as usize)
        .and_then(|_| serde_json::from_slice(&bytes).ok());
    let result = match request {
        Some(req) => tokio::time::timeout(Duration::from_secs(80), operation(req))
            .await
            .unwrap_or(Err("timeout")),
        None => Err("unsupported"),
    };
    let output = result.unwrap_or_else(failure);
    if !fits(&output, MAX_BYTES) {
        println!("{}", failure("limit"));
    } else {
        use std::io::Write;
        let mut out = io::BufWriter::new(io::stdout().lock());
        if serde_json::to_writer(&mut out, &output).is_ok() {
            let _ = out.write_all(b"\n");
        }
    }
}
#[cfg(test)]
mod tests {
    struct Offline {
        fail_second: bool,
    }
    const THREAD: &str = "00000000-0000-4000-8000-000000000001";
    fn offset(c: &Option<String>) -> usize {
        c.as_ref().map(|s| s.parse().unwrap()).unwrap_or_default()
    }
    #[tokio::test(flavor = "current_thread")]
    async fn archived_active_and_long_history_walk_all_pages() {
        let fixture = Offline { fail_second: false };
        let index = list(&fixture, "A").await.unwrap();
        let rows = index["threads"].as_array().unwrap();
        assert_eq!(rows.len(), 193);
        assert_eq!(rows[0]["title"], "192");
        assert_eq!(rows[192]["title"], "0");
        let history = read(&fixture, "A", THREAD).await.unwrap();
        let rows = history["messages"].as_array().unwrap();
        assert_eq!(rows.len(), 258);
        for (i, row) in rows.iter().enumerate() {
            assert_eq!(row["role"], if i % 2 == 0 { "user" } else { "assistant" });
            assert_eq!(row["text"], format!("第 {i} 条"));
        }
        assert_eq!(
            read(&Offline { fail_second: true }, "A", THREAD)
                .await
                .unwrap_err(),
            "network"
        );
    }
    impl Source for Offline {
        async fn index(&self, q: &cloud::ThreadListQuery) -> Result<IndexPage> {
            assert!(q.originators.is_empty());
            let (start, stop) = if q.archived { (101, 193) } else { (0, 102) };
            let pos = start + offset(&q.cursor);
            let end = stop.min(pos + q.limit.unwrap() as usize);
            Ok(IndexPage {
                rows: (pos..end)
                    .map(|i| {
                        (
                            Uuid::from_u128(i as u128 + 1).to_string(),
                            i.to_string(),
                            i as i64,
                        )
                    })
                    .collect(),
                next: (end < stop).then(|| (end - start).to_string()),
            })
        }
        async fn messages(&self, q: &cloud::ListItemsRequest) -> Result<MessagePage> {
            assert_eq!(q.thread_id, THREAD);
            assert!(q.turn_id.is_none());
            assert_eq!(q.page.order, cloud::HistoryOrder::Ascending);
            let pos = offset(&q.page.cursor);
            if self.fail_second && pos > 0 {
                return Err("network");
            }
            let end = 258.min(pos + q.page.limit.unwrap() as usize);
            let items = (pos..end)
                .map(|i| {
                    let text = format!("第 {i} 条");
                    let item = if i % 2 == 0 {
                        cloud::ItemSummary::UserMessage {
                            id: "question".into(),
                            client_id: None,
                            content: vec![cloud::UserMessageInput::Text {
                                text,
                                text_elements: vec![],
                            }],
                        }
                    } else {
                        cloud::ItemSummary::AgentMessage {
                            id: "answer".into(),
                            text,
                            phase: None,
                            questions: None,
                            file_environment: None,
                        }
                    };
                    ((i / 2).to_string(), item)
                })
                .collect();
            Ok(MessagePage {
                thread: THREAD.into(),
                items,
                next: (end < 258).then(|| end.to_string()),
            })
        }
    }
    use super::*;
    fn resume(page: &Value, id: Option<&str>) -> Option<Position> {
        if page["nextCursor"].is_null() {
            return None;
        }
        let request = json!({"cursor":page["nextCursor"],"account":"A"});
        Some(Position::parse(&request, "A", id).unwrap())
    }

    #[tokio::test(flavor = "current_thread")]
    async fn independent_pages_resume_after_a_failure_and_cross_the_archive_boundary() {
        let client = Offline { fail_second: false };
        let mut index = HashSet::new();
        let mut pos = Position::default();
        let mut seen_archive = false;
        loop {
            seen_archive |= pos.archive;
            let reply = page(&client, "A", None, pos).await.unwrap();
            let rows = reply["threads"].as_array().unwrap();
            assert!(rows.len() <= 50);
            for row in rows {
                index.insert(row["id"].as_str().unwrap().to_owned());
            }
            let Some(next) = resume(&reply, None) else {
                break;
            };
            pos = next;
        }
        assert!(seen_archive);
        assert_eq!(index.len(), 193);

        let mut all = Vec::new();
        let mut pos = Position::default();
        let mut attempts = 0;
        loop {
            let reply = page(&client, "A", Some(THREAD), pos).await.unwrap();
            assert_eq!(reply["thread"], THREAD);
            let rows = reply["messages"].as_array().unwrap();
            assert!(rows.len() <= 16);
            all.extend(rows.iter().cloned());
            attempts += 1;
            let Some(next) = resume(&reply, Some(THREAD)) else {
                break;
            };
            if attempts == 1 {
                let broken = Offline { fail_second: true };
                assert_eq!(
                    page(&broken, "A", Some(THREAD), next).await.unwrap_err(),
                    "network"
                );
            }
            pos = resume(&reply, Some(THREAD)).unwrap();
        }
        let legacy = read(&client, "A", THREAD).await.unwrap();
        assert_eq!(all, *legacy["messages"].as_array().unwrap());
        let ids: HashSet<_> = all.iter().map(|m| m["id"].as_str().unwrap()).collect();
        assert_eq!(ids.len(), 258);
        for n in [0, 129, 257] {
            assert_eq!(all[n]["text"], format!("第 {n} 条"));
        }
    }

    #[test]
    fn continuation_scope_and_encoded_size_are_checked() {
        let p = Position {
            archive: false,
            cursor: Some("游标".into()),
        };
        let encoded = p.encode("A", Some(THREAD));
        let request = json!({"account":"A","cursor":encoded});
        let parsed = Position::parse(&request, "A", Some(THREAD)).unwrap();
        assert_eq!(parsed.cursor, p.cursor);
        assert!(Position::parse(&request, "A", None).is_err());
        assert!(Position::parse(&request, "B", Some(THREAD)).is_err());
        let other = "00000000-0000-4000-8000-000000000002";
        assert!(Position::parse(&request, "A", Some(other)).is_err());
        for malformed in [
            json!({"cursor":encoded}),
            json!({"account":"A","cursor":""}),
            json!({"account":"A","cursor":"f".repeat(MAX_CURSOR*2+68)}),
            json!({"account":"A","cursor":format!("{encoded}ff")}),
        ] {
            assert!(Position::parse(&malformed, "A", Some(THREAD)).is_err());
        }
        let escaped = json!({"text":"\u{0}\"\\\n"});
        let bytes = escaped.to_string().len();
        assert!(fits(&escaped, bytes));
        assert!(!fits(&escaped, bytes - 1));
    }

    #[tokio::test(flavor = "current_thread")]
    async fn only_transient_failures_are_retried() {
        let mut attempts = 0;
        let outcome = retry(|| {
            attempts += 1;
            std::future::ready(match attempts {
                1 => Err("network"),
                2 => Err("timeout"),
                _ => Ok(42),
            })
        })
        .await;
        assert_eq!(outcome, Ok(42));
        assert_eq!(attempts, 3);
        for code in [
            "auth",
            "account",
            "thread",
            "permission",
            "unsupported",
            "network",
        ] {
            let mut count = 0;
            let result = retry(|| {
                count += 1;
                std::future::ready(Err::<(), _>(code))
            })
            .await;
            assert_eq!(result, Err(code));
            assert_eq!(count, if code == "network" { 3 } else { 1 });
        }
    }

    struct Large;
    impl Source for Large {
        async fn index(&self, _: &cloud::ThreadListQuery) -> Result<IndexPage> {
            unreachable!()
        }
        async fn messages(&self, q: &cloud::ListItemsRequest) -> Result<MessagePage> {
            let pos = offset(&q.page.cursor);
            let end = 33.min(pos + q.page.limit.unwrap() as usize);
            let items = (pos..end)
                .map(|n| {
                    (
                        n.to_string(),
                        cloud::ItemSummary::AgentMessage {
                            id: "repeated-item-id".into(),
                            text: "x".repeat(512 * 1024),
                            phase: None,
                            questions: None,
                            file_environment: None,
                        },
                    )
                })
                .collect();
            Ok(MessagePage {
                thread: THREAD.into(),
                items,
                next: (end < 33).then(|| end.to_string()),
            })
        }
    }
    #[tokio::test(flavor = "current_thread")]
    async fn large_transcripts_are_split_without_losing_a_boundary_item() {
        let mut pos = Position::default();
        let mut count = 0;
        let mut bytes = 0;
        loop {
            let result = page(&Large, "A", Some(THREAD), pos).await.unwrap();
            assert!(fits(&result, PAGE_TARGET));
            for row in result["messages"].as_array().unwrap() {
                assert_eq!(row["id"], format!("{count}/repeated-item-id"));
                bytes += row["text"].as_str().unwrap().len();
                count += 1;
            }
            let Some(next) = resume(&result, Some(THREAD)) else {
                break;
            };
            pos = next;
        }
        assert_eq!(count, 33);
        assert!(bytes > 16 * 1024 * 1024);
    }

    #[test]
    fn separate_identities_and_stale_pages() {
        assert_ne!(identity("a", "b"), identity("b", "a"));
        let mut p = Pages::default();
        p.next(Some("cursor".into())).unwrap();
        assert!(p.next(Some("cursor".into())).is_err());
    }
    #[test]
    fn overlap_preserves_repeated_prompts_with_new_ids() {
        let mut t = Transcript::default();
        for i in (0..140).chain(125..140) {
            t.add(
                format!("t{i}"),
                cloud::ItemSummary::UserMessage {
                    id: "same".into(),
                    client_id: None,
                    content: vec![cloud::UserMessageInput::Text {
                        text: "重复的提问".into(),
                        text_elements: vec![],
                    }],
                },
            )
            .unwrap();
        }
        assert_eq!(t.messages.len(), 140);
        for i in [0, 70, 139] {
            assert_eq!(t.messages[i]["id"], format!("t{i}/same"))
        }
    }
}

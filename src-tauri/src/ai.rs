//! AI 助手 BYOK(PRD §7.8):Key 进系统钥匙串;请求直达用户 Base URL;可取消。
//! 无砚知中转。允许 http://127.0.0.1 对接本地 Ollama。

use keyring::Entry;
use serde::Serialize;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};
use url::Url;

const SERVICE: &str = "com.yanzhi.notes";
const ACCOUNT: &str = "ai-api-key";
/// 本机 Key 缓存:进程内优先,持久层为系统钥匙串 + App Data 0600 备份。
/// 备份只用于钥匙串异常/开发环境重编译后恢复,不进知识库、不导出、不上传。
static AI_KEY_CACHE: Mutex<Option<String>> = Mutex::new(None);

fn key_cache_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|dir| dir.join(".ai-key"))
        .map_err(|e| format!("无法定位本机 Key 缓存: {e}"))
}

fn write_key_cache(app: &AppHandle, key: &str) -> Result<(), String> {
    let path = key_cache_path(app)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("创建本机 Key 缓存目录失败: {e}"))?;
    }
    std::fs::write(&path, key).map_err(|e| format!("写入本机 Key 缓存失败: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600))
            .map_err(|e| format!("设置本机 Key 缓存权限失败: {e}"))?;
    }
    Ok(())
}

fn is_url_like(value: &str) -> bool {
    let v = value.trim().to_ascii_lowercase();
    v.starts_with("http://") || v.starts_with("https://")
}

fn read_key_cache(app: &AppHandle) -> Result<Option<String>, String> {
    let path = key_cache_path(app)?;
    match std::fs::read_to_string(&path) {
        Ok(key) if is_url_like(&key) => {
            // 误把 Base URL 粘进 Key 栏时会写入缓存;它不是凭证,清掉并回退到钥匙串
            let _ = remove_key_cache(app);
            Ok(None)
        }
        Ok(key) => Ok(Some(key)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("读取本机 Key 缓存失败: {e}")),
    }
}

fn remove_key_cache(app: &AppHandle) -> Result<(), String> {
    let path = key_cache_path(app)?;
    match std::fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("清除本机 Key 缓存失败: {e}")),
    }
}

/// 进行中请求的取消通道(request_id → oneshot)
pub struct AiCancelMap(pub Mutex<HashMap<String, tokio::sync::oneshot::Sender<()>>>);

impl Default for AiCancelMap {
    fn default() -> Self {
        Self(Mutex::new(HashMap::new()))
    }
}

fn key_entry() -> Result<Entry, String> {
    Entry::new(SERVICE, ACCOUNT).map_err(|e| format!("钥匙串不可用: {e}"))
}

#[tauri::command]
pub fn set_ai_key(key: String, app: AppHandle) -> Result<(), String> {
    let key = key.trim();
    if key.is_empty() {
        return clear_ai_key(app);
    }
    if is_url_like(key) {
        return Err("API Key 不能是 URL,请填写服务商提供的 Key".into());
    }

    let keyring_result = key_entry().and_then(|entry| {
        entry
            .set_password(key)
            .map_err(|e| format!("写入系统钥匙串失败: {e}"))
    });
    let cache_result = write_key_cache(&app, key);
    if keyring_result.is_err() && cache_result.is_err() {
        return Err(format!(
            "{keyring_err:?};{cache_err:?}",
            keyring_err = keyring_result.unwrap_err(),
            cache_err = cache_result.unwrap_err(),
        ));
    }
    *AI_KEY_CACHE.lock().unwrap() = Some(key.to_string());
    Ok(())
}

#[tauri::command]
pub fn clear_ai_key(app: AppHandle) -> Result<(), String> {
    *AI_KEY_CACHE.lock().unwrap() = None;
    let keyring_result = match key_entry().and_then(|entry| {
        entry
            .delete_credential()
            .map_err(|e| format!("清除系统钥匙串失败: {e}"))
    }) {
        Ok(()) => Ok(()),
        Err(e) if e.contains("NoEntry") => Ok(()),
        Err(e) => Err(e),
    };
    let cache_result = remove_key_cache(&app);
    if keyring_result.is_err() && cache_result.is_err() {
        // 两者都不存在时视为已清除;此处仅在真实清除失败时返回。
        return Err(format!(
            "{keyring_err:?};{cache_err:?}",
            keyring_err = keyring_result.unwrap_err(),
            cache_err = cache_result.unwrap_err(),
        ));
    }
    Ok(())
}

#[tauri::command]
pub fn has_ai_key(app: AppHandle) -> Result<bool, String> {
    if AI_KEY_CACHE
        .lock()
        .unwrap()
        .as_ref()
        .is_some_and(|key| !key.trim().is_empty())
    {
        return Ok(true);
    }
    if let Ok(Some(key)) = read_key_cache(&app) {
        if !key.trim().is_empty() {
            *AI_KEY_CACHE.lock().unwrap() = Some(key);
            return Ok(true);
        }
    }
    match key_entry()?.get_password() {
        Ok(p) => {
            let has = !p.trim().is_empty();
            if has {
                *AI_KEY_CACHE.lock().unwrap() = Some(p);
            }
            Ok(has)
        }
        Err(keyring::Error::NoEntry) => Ok(false),
        Err(_) => Ok(false),
    }
}

fn read_key(app: &AppHandle) -> Result<String, String> {
    if let Some(key) = AI_KEY_CACHE.lock().unwrap().as_ref() {
        if !key.trim().is_empty() {
            return Ok(key.clone());
        }
    }
    if let Ok(Some(key)) = read_key_cache(app) {
        if !key.trim().is_empty() {
            *AI_KEY_CACHE.lock().unwrap() = Some(key.clone());
            return Ok(key);
        }
    }
    match key_entry()?.get_password() {
        Ok(p) if !p.trim().is_empty() => {
            *AI_KEY_CACHE.lock().unwrap() = Some(p.clone());
            Ok(p)
        }
        Ok(_) | Err(keyring::Error::NoEntry) => Err("未配置 API Key".into()),
        Err(_) => read_key_cache(app)?
            .filter(|key| !key.trim().is_empty())
            .ok_or_else(|| "未配置 API Key".to_string()),
    }
}

fn normalize_base(base: &str) -> Result<String, String> {
    let raw = base.trim().trim_end_matches('/');
    if raw.is_empty() {
        return Err("请填写 API Base URL".into());
    }
    let u = Url::parse(raw).map_err(|_| "API Base URL 无效".to_string())?;
    match u.scheme() {
        "https" => {}
        "http" => {
            let host = u.host_str().unwrap_or("");
            if host != "127.0.0.1" && host != "localhost" {
                return Err("仅允许 https,或本机 http://127.0.0.1 / localhost".into());
            }
        }
        _ => return Err("仅支持 http(s)".into()),
    }
    Ok(raw.to_string())
}

fn chat_url(base: &str) -> String {
    let b = base.trim_end_matches('/');
    if is_anthropic_base(b) {
        return format!("{b}/v1/messages");
    }
    // 智谱 /api/v1 是 Responses API 基址;本应用只支持 Chat Completions,
    // 因此对话补全仍走智谱 OpenAI 兼容的 paas/v4 端点(模型列表仍可用 /api/v1/models)。
    if is_zhipu_api_v1(b) {
        return "https://open.bigmodel.cn/api/paas/v4/chat/completions".to_string();
    }
    if b.ends_with("/chat/completions") {
        return b.to_string();
    }
    // /v1、智谱 /v4 等版本后缀 → 直接拼 chat/completions
    if let Some(i) = b.rfind("/v") {
        let rest = &b[i + 2..];
        if !rest.is_empty() && rest.bytes().all(|c| c.is_ascii_digit()) {
            return format!("{b}/chat/completions");
        }
    }
    format!("{b}/v1/chat/completions")
}

fn is_anthropic_base(base: &str) -> bool {
    base.trim()
        .trim_end_matches('/')
        .to_ascii_lowercase()
        .starts_with("https://api.kimi.com/coding")
}

fn is_zhipu_api_v1(base: &str) -> bool {
    let b = base.trim().trim_end_matches('/').to_ascii_lowercase();
    b == "https://open.bigmodel.cn/api/v1"
        || b == "https://open.bigmodel.cn/api/v1/chat/completions"
}

fn models_url(base: &str) -> String {
    let b = base
        .trim()
        .trim_end_matches('/')
        .strip_suffix("/chat/completions")
        .unwrap_or(base.trim().trim_end_matches('/'));
    if is_anthropic_base(b) {
        return format!("{b}/v1/models");
    }
    if b.ends_with("/models") {
        return b.to_string();
    }
    if let Some(i) = b.rfind("/v") {
        let rest = &b[i + 2..];
        if !rest.is_empty() && rest.bytes().all(|c| c.is_ascii_digit()) {
            return format!("{b}/models");
        }
    }
    format!("{b}/v1/models")
}

#[derive(Serialize)]
struct ChatMessage<'a> {
    role: &'a str,
    content: &'a str,
}

#[derive(Serialize)]
struct ChatBody<'a> {
    model: &'a str,
    messages: Vec<ChatMessage<'a>>,
    temperature: f32,
    #[serde(skip_serializing_if = "Option::is_none")]
    max_tokens: Option<u32>,
}

#[derive(serde::Deserialize)]
struct ChatResponse {
    choices: Option<Vec<ChatChoice>>,
    error: Option<ApiError>,
}

#[derive(serde::Deserialize)]
struct ModelsResponse {
    data: Option<Vec<ModelItem>>,
    /// 智谱 /api/v1/models 返回的是 models[].slug,不是 OpenAI 的 data[].id
    models: Option<Vec<ZhipuModelItem>>,
    error: Option<ApiError>,
    #[serde(default)]
    msg: Option<String>,
    #[serde(default)]
    success: Option<bool>,
}

#[derive(serde::Deserialize)]
struct ModelItem {
    id: Option<String>,
}

#[derive(serde::Deserialize)]
struct ZhipuModelItem {
    slug: Option<String>,
    id: Option<String>,
}

#[derive(serde::Deserialize)]
struct AnthropicResponse {
    content: Option<Vec<AnthropicContent>>,
    error: Option<ApiError>,
    #[serde(default)]
    stop_reason: Option<String>,
}

#[derive(serde::Deserialize)]
struct AnthropicContent {
    #[serde(rename = "type")]
    kind: Option<String>,
    text: Option<String>,
}

#[derive(serde::Deserialize)]
struct ChatChoice {
    message: Option<ChatMsg>,
    #[serde(default)]
    finish_reason: Option<String>,
}

#[derive(serde::Deserialize)]
struct ChatMsg {
    content: Option<String>,
}

#[derive(serde::Deserialize)]
struct ApiError {
    message: Option<String>,
}

async fn post_chat(
    base: &str,
    model: &str,
    system: &str,
    user: &str,
    temperature: f32,
    max_tokens: Option<u32>,
    api_key: &str,
    cancel_rx: tokio::sync::oneshot::Receiver<()>,
) -> Result<String, String> {
    if is_anthropic_base(base) {
        return post_anthropic_chat(
            base,
            model,
            system,
            user,
            temperature,
            max_tokens,
            api_key,
            cancel_rx,
        )
        .await;
    }
    let url = chat_url(base);
    let body = ChatBody {
        model,
        messages: vec![
            ChatMessage {
                role: "system",
                content: system,
            },
            ChatMessage {
                role: "user",
                content: user,
            },
        ],
        temperature,
        max_tokens,
    };
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(120))
        .build()
        .map_err(|e| format!("HTTP 客户端失败: {e}"))?;

    let mut req = client
        .post(&url)
        .header("Content-Type", "application/json")
        .json(&body);
    if !api_key.is_empty() {
        req = req.bearer_auth(api_key);
    }

    let send = req.send();
    tokio::pin!(send);
    tokio::pin!(cancel_rx);

    let response = tokio::select! {
        biased;
        _ = &mut cancel_rx => {
            return Err("已取消".into());
        }
        res = &mut send => {
            res.map_err(|e| {
                if e.is_timeout() {
                    "请求超时".into()
                } else {
                    format!("网络错误: {e}")
                }
            })?
        }
    };

    let status = response.status();
    let text = response
        .text()
        .await
        .map_err(|e| format!("读取响应失败: {e}"))?;

    let parsed: ChatResponse = serde_json::from_str(&text).unwrap_or(ChatResponse {
        choices: None,
        error: None,
    });
    if let Some(err) = parsed.error {
        return Err(err
            .message
            .unwrap_or_else(|| format!("接口错误 HTTP {status}")));
    }
    if !status.is_success() {
        let snippet: String = text.chars().take(200).collect();
        return Err(format!("HTTP {status}: {snippet}"));
    }
    let content = parsed
        .choices
        .and_then(|c| c.into_iter().next())
        .and_then(|c| c.message)
        .and_then(|m| m.content)
        .unwrap_or_default()
        .trim()
        .to_string();
    if content.is_empty() {
        return Err("模型返回空内容".into());
    }
    Ok(content)
}

async fn post_anthropic_chat(
    base: &str,
    model: &str,
    system: &str,
    user: &str,
    temperature: f32,
    max_tokens: Option<u32>,
    api_key: &str,
    cancel_rx: tokio::sync::oneshot::Receiver<()>,
) -> Result<String, String> {
    let url = format!("{}/v1/messages", base.trim().trim_end_matches('/'));
    let body = serde_json::json!({
        "model": model,
        "system": system,
        "messages": [{ "role": "user", "content": user }],
        "temperature": temperature,
        "max_tokens": max_tokens.unwrap_or(2048),
    });
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(120))
        .build()
        .map_err(|e| format!("HTTP 客户端失败: {e}"))?;
    let mut req = client
        .post(&url)
        .header("Content-Type", "application/json")
        .header("anthropic-version", "2023-06-01")
        .json(&body);
    if !api_key.is_empty() {
        req = req.bearer_auth(api_key).header("x-api-key", api_key);
    }

    let send = req.send();
    tokio::pin!(send);
    tokio::pin!(cancel_rx);
    let response = tokio::select! {
        biased;
        _ = &mut cancel_rx => return Err("已取消".into()),
        res = &mut send => res.map_err(|e| {
            if e.is_timeout() { "请求超时".into() } else { format!("网络错误: {e}") }
        })?
    };
    let status = response.status();
    let text = response
        .text()
        .await
        .map_err(|e| format!("读取响应失败: {e}"))?;
    let parsed: AnthropicResponse = serde_json::from_str(&text).unwrap_or(AnthropicResponse {
        content: None,
        error: None,
        stop_reason: None,
    });
    if let Some(err) = parsed.error {
        return Err(err
            .message
            .unwrap_or_else(|| format!("接口错误 HTTP {status}")));
    }
    if !status.is_success() {
        let snippet: String = text.chars().take(200).collect();
        return Err(format!("HTTP {status}: {snippet}"));
    }
    let content = parsed
        .content
        .unwrap_or_default()
        .into_iter()
        .filter(|part| part.kind.as_deref().unwrap_or("text") == "text")
        .filter_map(|part| part.text)
        .collect::<Vec<_>>()
        .join("")
        .trim()
        .to_string();
    if content.is_empty() {
        return Err("模型返回空内容".into());
    }
    Ok(content)
}

#[derive(Clone, Serialize)]
struct AiStreamEvent {
    #[serde(rename = "requestId")]
    request_id: String,
    /// 正文增量(空串不序列化)
    #[serde(skip_serializing_if = "String::is_empty")]
    delta: String,
    /// 思考过程增量(DeepSeek reasoning_content / Anthropic thinking_delta)
    #[serde(skip_serializing_if = "String::is_empty")]
    reasoning: String,
}

/// 流式请求最终结果:全文 + 思考过程 + 结束原因(OpenAI length / Anthropic max_tokens 表示截断)
#[derive(Serialize)]
pub struct AiChatResult {
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reasoning: Option<String>,
    #[serde(rename = "finishReason")]
    pub finish_reason: Option<String>,
}

fn emit_ai_delta(app: &AppHandle, request_id: &str, delta: &str) {
    if delta.is_empty() {
        return;
    }
    let _ = app.emit(
        "ai-stream",
        AiStreamEvent {
            request_id: request_id.to_string(),
            delta: delta.to_string(),
            reasoning: String::new(),
        },
    );
}

fn emit_ai_reasoning(app: &AppHandle, request_id: &str, reasoning: &str) {
    if reasoning.is_empty() {
        return;
    }
    let _ = app.emit(
        "ai-stream",
        AiStreamEvent {
            request_id: request_id.to_string(),
            delta: String::new(),
            reasoning: reasoning.to_string(),
        },
    );
}

/// 从字节缓冲取出一个完整 SSE 事件(空行分隔,兼容 \n\n、\r\n\r\n、\n\r\n)
fn take_sse_event(buf: &mut Vec<u8>) -> Option<String> {
    let len = buf.len();
    let mut found: Option<(usize, usize)> = None;
    let mut i = 0;
    while i < len {
        if buf[i] == b'\n' {
            if i + 1 < len && buf[i + 1] == b'\n' {
                found = Some((i, 2));
                break;
            }
            if i + 2 < len && buf[i + 1] == b'\r' && buf[i + 2] == b'\n' {
                found = Some((i, 3));
                break;
            }
        } else if buf[i] == b'\r' && i + 3 < len && &buf[i..i + 4] == b"\r\n\r\n" {
            found = Some((i, 4));
            break;
        }
        i += 1;
    }
    let (idx, sep) = found?;
    let event = String::from_utf8_lossy(&buf[..idx]).to_string();
    buf.drain(..idx + sep);
    Some(event)
}

/// 单个 SSE 事件里的增量:正文与思考过程可能同时出现(极少),分开携带
#[derive(Default)]
struct StreamPiece {
    text: String,
    reasoning: String,
}

impl StreamPiece {
    fn is_empty(&self) -> bool {
        self.text.is_empty() && self.reasoning.is_empty()
    }
}

fn non_empty_str(value: Option<&str>) -> Option<String> {
    value
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
}

/// 解析单个 SSE 事件,返回本段增量文本/思考过程并更新 finish_reason
fn parse_sse_event(
    event: &str,
    anthropic: bool,
    finish: &mut Option<String>,
) -> Result<Option<StreamPiece>, String> {
    let mut data_parts: Vec<String> = Vec::new();
    for line in event.lines() {
        if let Some(rest) = line.strip_prefix("data:") {
            data_parts.push(rest.trim_start().to_string());
        }
    }
    if data_parts.is_empty() {
        return Ok(None);
    }
    let data = data_parts.join("\n");
    let data = data.trim();
    if data.is_empty() || data == "[DONE]" {
        return Ok(None);
    }
    let value: serde_json::Value = match serde_json::from_str(data) {
        Ok(v) => v,
        Err(_) => return Ok(None),
    };
    if let Some(err) = value
        .get("error")
        .and_then(|e| e.get("message"))
        .and_then(|m| m.as_str())
    {
        return Err(err.to_string());
    }
    if anthropic {
        let kind = value.get("type").and_then(|t| t.as_str()).unwrap_or("");
        if kind == "content_block_delta" || kind == "content_block_start" {
            let mut piece = StreamPiece::default();
            // Anthropic thinking 块:content_block_delta 的 delta.thinking,或 start 的 content_block.thinking
            if let Some(thinking) = non_empty_str(value.pointer("/delta/thinking").and_then(|v| v.as_str()))
                .or_else(|| non_empty_str(value.pointer("/content_block/thinking").and_then(|v| v.as_str())))
            {
                piece.reasoning = thinking;
            }
            if let Some(text) = non_empty_str(value.pointer("/delta/text").and_then(|v| v.as_str()))
                .or_else(|| non_empty_str(value.pointer("/content_block/text").and_then(|v| v.as_str())))
            {
                piece.text = text;
            }
            return Ok((!piece.is_empty()).then_some(piece));
        }
        if kind == "message_delta" {
            if let Some(reason) = value
                .pointer("/delta/stop_reason")
                .and_then(|r| r.as_str())
            {
                *finish = Some(reason.to_string());
            }
        }
        return Ok(None);
    }
    let Some(choice) = value.pointer("/choices/0") else {
        return Ok(None);
    };
    if let Some(reason) = choice.get("finish_reason").and_then(|r| r.as_str()) {
        *finish = Some(reason.to_string());
    }
    let mut piece = StreamPiece::default();
    // DeepSeek / Kimi / GLM 等 OpenAI 兼容推理模型:delta.reasoning_content,部分网关叫 delta.reasoning
    if let Some(reasoning) = non_empty_str(
        choice
            .pointer("/delta/reasoning_content")
            .and_then(|c| c.as_str())
            .or_else(|| choice.pointer("/delta/reasoning").and_then(|c| c.as_str()))
            .or_else(|| choice.pointer("/message/reasoning_content").and_then(|c| c.as_str())),
    ) {
        piece.reasoning = reasoning;
    }
    if let Some(content) = non_empty_str(
        choice
            .pointer("/delta/content")
            .and_then(|c| c.as_str())
            .or_else(|| choice.pointer("/message/content").and_then(|c| c.as_str())),
    ) {
        piece.text = content;
    }
    Ok((!piece.is_empty()).then_some(piece))
}

/// 服务端忽略 stream 返回普通 JSON 时按非流式兜底,保证功能不降级
fn parse_non_stream_body(
    text: &str,
    anthropic: bool,
    status: reqwest::StatusCode,
) -> Result<AiChatResult, String> {
    if anthropic {
        let parsed: AnthropicResponse = serde_json::from_str(text).unwrap_or(AnthropicResponse {
            content: None,
            error: None,
            stop_reason: None,
        });
        if let Some(err) = parsed.error {
            return Err(err
                .message
                .unwrap_or_else(|| format!("接口错误 HTTP {status}")));
        }
        if !status.is_success() {
            let snippet: String = text.chars().take(200).collect();
            return Err(format!("HTTP {status}: {snippet}"));
        }
        let content = parsed
            .content
            .unwrap_or_default()
            .into_iter()
            .filter(|part| part.kind.as_deref().unwrap_or("text") == "text")
            .filter_map(|part| part.text)
            .collect::<Vec<_>>()
            .join("")
            .trim()
            .to_string();
        if content.is_empty() {
            return Err("模型返回空内容".into());
        }
        return Ok(AiChatResult {
            text: content,
            reasoning: None,
            finish_reason: parsed.stop_reason,
        });
    }
    let parsed: ChatResponse = serde_json::from_str(text).unwrap_or(ChatResponse {
        choices: None,
        error: None,
    });
    if let Some(err) = parsed.error {
        return Err(err
            .message
            .unwrap_or_else(|| format!("接口错误 HTTP {status}")));
    }
    if !status.is_success() {
        let snippet: String = text.chars().take(200).collect();
        return Err(format!("HTTP {status}: {snippet}"));
    }
    let choice = parsed.choices.and_then(|c| c.into_iter().next());
    let finish_reason = choice.as_ref().and_then(|c| c.finish_reason.clone());
    let content = choice
        .and_then(|c| c.message)
        .and_then(|m| m.content)
        .unwrap_or_default()
        .trim()
        .to_string();
    if content.is_empty() {
        return Err("模型返回空内容".into());
    }
    Ok(AiChatResult {
        text: content,
        reasoning: None,
        finish_reason,
    })
}

async fn post_chat_stream(
    app: &AppHandle,
    base: &str,
    model: &str,
    system: &str,
    user: &str,
    temperature: f32,
    max_tokens: Option<u32>,
    api_key: &str,
    request_id: &str,
    cancel_rx: tokio::sync::oneshot::Receiver<()>,
) -> Result<AiChatResult, String> {
    let anthropic = is_anthropic_base(base);
    let url = chat_url(base);
    let mut body = if anthropic {
        serde_json::json!({
            "model": model,
            "system": system,
            "messages": [{ "role": "user", "content": user }],
            "temperature": temperature,
            "max_tokens": max_tokens.unwrap_or(2048),
            "stream": true,
        })
    } else {
        serde_json::json!({
            "model": model,
            "messages": [
                { "role": "system", "content": system },
                { "role": "user", "content": user }
            ],
            "temperature": temperature,
            "stream": true,
        })
    };
    if let Some(mt) = max_tokens {
        body["max_tokens"] = serde_json::json!(mt);
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(120))
        .build()
        .map_err(|e| format!("HTTP 客户端失败: {e}"))?;
    let mut req = client
        .post(&url)
        .header("Content-Type", "application/json")
        .json(&body);
    if anthropic {
        req = req.header("anthropic-version", "2023-06-01");
        if !api_key.is_empty() {
            req = req.bearer_auth(api_key).header("x-api-key", api_key);
        }
    } else if !api_key.is_empty() {
        req = req.bearer_auth(api_key);
    }

    let send = req.send();
    tokio::pin!(send);
    tokio::pin!(cancel_rx);
    let mut response = tokio::select! {
        biased;
        _ = &mut cancel_rx => return Err("已取消".into()),
        res = &mut send => res.map_err(|e| {
            if e.is_timeout() { "请求超时".into() } else { format!("网络错误: {e}") }
        })?,
    };
    let status = response.status();
    let is_event_stream = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|v| v.to_ascii_lowercase().contains("text/event-stream"))
        .unwrap_or(false);
    if !status.is_success() || !is_event_stream {
        let text = response
            .text()
            .await
            .map_err(|e| format!("读取响应失败: {e}"))?;
        let result = parse_non_stream_body(&text, anthropic, status)?;
        emit_ai_delta(app, request_id, &result.text);
        return Ok(result);
    }

    let mut buf: Vec<u8> = Vec::new();
    let mut full = String::new();
    let mut full_reasoning = String::new();
    let mut finish: Option<String> = None;
    let handle_piece = |piece: StreamPiece,
                            full: &mut String,
                            full_reasoning: &mut String| {
        if !piece.reasoning.is_empty() {
            full_reasoning.push_str(&piece.reasoning);
            emit_ai_reasoning(app, request_id, &piece.reasoning);
        }
        if !piece.text.is_empty() {
            full.push_str(&piece.text);
            emit_ai_delta(app, request_id, &piece.text);
        }
    };
    loop {
        tokio::select! {
            biased;
            _ = &mut cancel_rx => return Err("已取消".into()),
            chunk = response.chunk() => {
                match chunk {
                    Ok(Some(bytes)) => {
                        buf.extend_from_slice(&bytes);
                        while let Some(event) = take_sse_event(&mut buf) {
                            if let Some(piece) = parse_sse_event(&event, anthropic, &mut finish)? {
                                handle_piece(piece, &mut full, &mut full_reasoning);
                            }
                        }
                    }
                    Ok(None) => break,
                    Err(e) => {
                        return Err(if e.is_timeout() {
                            "请求超时".into()
                        } else {
                            format!("读取响应失败: {e}")
                        });
                    }
                }
            }
        }
    }
    if !buf.is_empty() {
        let rest = String::from_utf8_lossy(&buf).to_string();
        if let Some(piece) = parse_sse_event(&rest, anthropic, &mut finish)? {
            handle_piece(piece, &mut full, &mut full_reasoning);
        }
    }
    let text = full.trim().to_string();
    if text.is_empty() {
        return Err(if full_reasoning.trim().is_empty() {
            "模型返回空内容".into()
        } else {
            "模型只输出了思考内容，未给出正文（可提高最大输出 tokens）".into()
        });
    }
    let reasoning = full_reasoning.trim().to_string();
    Ok(AiChatResult {
        text,
        reasoning: (!reasoning.is_empty()).then_some(reasoning),
        finish_reason: finish,
    })
}

#[tauri::command]
pub async fn ai_chat_stream(
    base_url: String,
    model: String,
    system: String,
    user: String,
    temperature: f32,
    max_tokens: Option<u32>,
    request_id: String,
    app: AppHandle,
    cancels: State<'_, AiCancelMap>,
) -> Result<AiChatResult, String> {
    let base = normalize_base(&base_url)?;
    let model = model.trim();
    if model.is_empty() {
        return Err("请填写模型名".into());
    }
    if system.trim().is_empty() || user.trim().is_empty() {
        return Err("上下文为空".into());
    }
    let key = read_key(&app)?;
    let (tx, rx) = tokio::sync::oneshot::channel();
    cancels.0.lock().unwrap().insert(request_id.clone(), tx);
    let temp = temperature.clamp(0.0, 2.0);
    let result = post_chat_stream(
        &app,
        &base,
        model,
        &system,
        &user,
        temp,
        max_tokens,
        &key,
        &request_id,
        rx,
    )
    .await;
    cancels.0.lock().unwrap().remove(&request_id);
    result
}

#[tauri::command]
pub async fn ai_list_models(
    base_url: String,
    key: Option<String>,
    app: AppHandle,
) -> Result<Vec<String>, String> {
    let base = normalize_base(&base_url)?;
    let key = match key {
        Some(k) if !k.trim().is_empty() => k.trim().to_string(),
        _ => read_key(&app)?,
    };
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| format!("HTTP 客户端失败: {e}"))?;
    let mut req = client.get(models_url(&base));
    if !key.is_empty() {
        req = req.bearer_auth(&key);
        if is_anthropic_base(&base) {
            req = req
                .header("x-api-key", &key)
                .header("anthropic-version", "2023-06-01");
        }
    }
    let response = req.send().await.map_err(|e| {
        if e.is_timeout() {
            "请求超时".to_string()
        } else {
            format!("网络错误: {e}")
        }
    })?;
    let status = response.status();
    let text = response
        .text()
        .await
        .map_err(|e| format!("读取响应失败: {e}"))?;
    let parsed: ModelsResponse = serde_json::from_str(&text).unwrap_or(ModelsResponse {
        data: None,
        models: None,
        error: None,
        msg: None,
        success: None,
    });
    if let Some(err) = parsed.error {
        return Err(err
            .message
            .unwrap_or_else(|| format!("接口错误 HTTP {status}")));
    }
    // 智谱 /api/v1 的错误是 HTTP 200 + {code,msg,success:false};不能误报成“没有模型”
    if parsed.success == Some(false) {
        return Err(parsed
            .msg
            .unwrap_or_else(|| format!("接口错误 HTTP {status}")));
    }
    if !status.is_success() {
        let snippet: String = text.chars().take(200).collect();
        return Err(format!("HTTP {status}: {snippet}"));
    }
    let mut models: Vec<String> = parsed
        .data
        .unwrap_or_default()
        .into_iter()
        .filter_map(|m| m.id)
        .chain(parsed.models.unwrap_or_default().into_iter().filter_map(|m| {
            m.slug.filter(|s| !s.trim().is_empty()).or(m.id)
        }))
        .map(|id| id.trim().to_string())
        .filter(|id| !id.is_empty())
        .collect();
    models.sort_unstable();
    models.dedup();
    if models.is_empty() {
        return Err("接口未返回可用模型".into());
    }
    Ok(models)
}

#[tauri::command]
pub async fn ai_test_connection(
    base_url: String,
    model: String,
    key: Option<String>,
    app: AppHandle,
    cancels: State<'_, AiCancelMap>,
) -> Result<String, String> {
    let base = normalize_base(&base_url)?;
    let model = model.trim();
    if model.is_empty() {
        return Err("请填写模型名".into());
    }
    let key = match key {
        Some(k) if !k.trim().is_empty() => k.trim().to_string(),
        _ => read_key(&app)?,
    };
    let id = format!("test-{}", now_ms());
    let (tx, rx) = tokio::sync::oneshot::channel();
    cancels.0.lock().unwrap().insert(id.clone(), tx);
    let result = post_chat(
        &base,
        model,
        "You are a connection probe. Reply with exactly: ok",
        "ping",
        0.0,
        Some(64),
        &key,
        rx,
    )
    .await;
    cancels.0.lock().unwrap().remove(&id);
    result.map(|_| "连接成功".into())
}

#[tauri::command]
pub async fn ai_chat(
    base_url: String,
    model: String,
    system: String,
    user: String,
    temperature: f32,
    max_tokens: Option<u32>,
    request_id: String,
    app: AppHandle,
    cancels: State<'_, AiCancelMap>,
) -> Result<String, String> {
    let base = normalize_base(&base_url)?;
    let model = model.trim();
    if model.is_empty() {
        return Err("请填写模型名".into());
    }
    if system.trim().is_empty() || user.trim().is_empty() {
        return Err("上下文为空".into());
    }
    let key = read_key(&app)?;
    let (tx, rx) = tokio::sync::oneshot::channel();
    cancels.0.lock().unwrap().insert(request_id.clone(), tx);
    let temp = temperature.clamp(0.0, 2.0);
    let result = post_chat(&base, model, &system, &user, temp, max_tokens, &key, rx).await;
    cancels.0.lock().unwrap().remove(&request_id);
    result
}

#[tauri::command]
pub fn ai_cancel(request_id: String, cancels: State<'_, AiCancelMap>) -> Result<(), String> {
    if let Some(tx) = cancels.0.lock().unwrap().remove(&request_id) {
        let _ = tx.send(());
    }
    Ok(())
}

fn now_ms() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::{chat_url, models_url, parse_sse_event, StreamPiece};

    #[test]
    fn models_url_version_suffix() {
        assert_eq!(
            models_url("https://api.kimi.com/coding/"),
            "https://api.kimi.com/coding/v1/models"
        );
        assert_eq!(
            models_url("https://api.moonshot.cn/v1"),
            "https://api.moonshot.cn/v1/models"
        );
        assert_eq!(
            models_url("https://open.bigmodel.cn/api/v1/"),
            "https://open.bigmodel.cn/api/v1/models"
        );
        assert_eq!(
            models_url("https://api.deepseek.com/v1/chat/completions"),
            "https://api.deepseek.com/v1/models"
        );
    }

    #[test]
    fn zhipu_v1_models_shape() {
        let parsed: super::ModelsResponse = serde_json::from_str(
            r#"{"models":[{"slug":"glm-5.4","display_name":"GLM-5.4"},{"id":"glm-5.3"}]}"#,
        )
        .unwrap();
        let ids: Vec<_> = parsed
            .models
            .unwrap()
            .into_iter()
            .filter_map(|m| m.slug.or(m.id))
            .collect();
        assert_eq!(ids, vec!["glm-5.4", "glm-5.3"]);
    }

    #[test]
    fn stream_piece_separates_reasoning_and_content() {
        let mut finish = None;
        let piece = parse_sse_event(
            "data: {\"choices\":[{\"delta\":{\"reasoning_content\":\"先想想\"}}]}",
            false,
            &mut finish,
        )
        .unwrap()
        .unwrap();
        assert_eq!(piece.reasoning, "先想想");
        assert!(piece.text.is_empty());

        let piece = parse_sse_event(
            "data: {\"choices\":[{\"delta\":{\"content\":\"正文\"},\"finish_reason\":\"stop\"}]}",
            false,
            &mut finish,
        )
        .unwrap()
        .unwrap();
        assert_eq!(piece.text, "正文");
        assert_eq!(finish.as_deref(), Some("stop"));
    }

    #[test]
    fn stream_piece_supports_anthropic_thinking() {
        let mut finish = None;
        let piece = parse_sse_event(
            "data: {\"type\":\"content_block_delta\",\"delta\":{\"type\":\"thinking_delta\",\"thinking\":\"推理\"}}",
            true,
            &mut finish,
        )
        .unwrap()
        .unwrap();
        assert_eq!(piece.reasoning, "推理");
        let piece = parse_sse_event(
            "data: {\"type\":\"content_block_delta\",\"delta\":{\"type\":\"text_delta\",\"text\":\"回答\"}}",
            true,
            &mut finish,
        )
        .unwrap()
        .unwrap();
        assert_eq!(piece.text, "回答");

        // 兼容网关的 reasoning 字段别名
        let piece = parse_sse_event(
            "data: {\"choices\":[{\"delta\":{\"reasoning\":\"思路\"}}]}",
            false,
            &mut finish,
        )
        .unwrap()
        .unwrap();
        assert_eq!(piece.reasoning, "思路");

        let _ = StreamPiece::default();
    }

    #[test]
    fn chat_url_version_suffix() {
        assert_eq!(
            chat_url("https://api.kimi.com/coding/"),
            "https://api.kimi.com/coding/v1/messages"
        );
        assert_eq!(
            chat_url("https://api.moonshot.cn/v1"),
            "https://api.moonshot.cn/v1/chat/completions"
        );
        assert_eq!(
            chat_url("https://open.bigmodel.cn/api/v1"),
            "https://open.bigmodel.cn/api/paas/v4/chat/completions"
        );
        assert_eq!(
            chat_url("https://api.deepseek.com/v1/chat/completions"),
            "https://api.deepseek.com/v1/chat/completions"
        );
    }
}

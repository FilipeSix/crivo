use std::time::{Duration, Instant};

use serde_json::{json, Value};
use url::Url;

use crate::models::{AiConnectionTestResult, AiProvider};

const AI_REQUEST_TIMEOUT_SECS: u64 = 45;

pub fn validate_ai_base_url(raw: &str) -> Result<Url, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Informe uma URL base http:// ou https:// válida.".into());
    }
    let parsed = Url::parse(trimmed)
        .map_err(|_| "URL base inválida. Use o formato http://... ou https://...".to_string())?;
    let scheme = parsed.scheme().to_ascii_lowercase();
    if scheme != "http" && scheme != "https" {
        return Err("Apenas URLs http:// ou https:// são permitidas para provedores de IA.".into());
    }
    if parsed.host_str().is_none() {
        return Err("URL base sem host válido.".into());
    }
    Ok(parsed)
}

pub fn parse_ollama_response(body: &str) -> Result<String, String> {
    let v: Value = serde_json::from_str(body)
        .map_err(|e| format!("Resposta inválida do Ollama: {}", e))?;
    if let Some(err) = v.get("error").and_then(Value::as_str) {
        return Err(format!("Ollama retornou erro: {}", err));
    }
    let content = v
        .pointer("/message/content")
        .and_then(Value::as_str)
        .or_else(|| v.get("response").and_then(Value::as_str))
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Ollama respondeu sem texto gerado.".to_string())?;
    Ok(content.to_string())
}

pub fn parse_gemini_response(body: &str) -> Result<String, String> {
    let v: Value = serde_json::from_str(body)
        .map_err(|e| format!("Resposta inválida do Gemini: {}", e))?;
    if let Some(msg) = v.pointer("/error/message").and_then(Value::as_str) {
        return Err(format!("Gemini retornou erro: {}", msg));
    }
    let parts = v
        .pointer("/candidates/0/content/parts")
        .and_then(Value::as_array)
        .ok_or_else(|| "Gemini respondeu sem candidatos de texto.".to_string())?;
    let text: Vec<&str> = parts
        .iter()
        .filter_map(|p| p.get("text").and_then(Value::as_str))
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect();
    if text.is_empty() {
        return Err("Gemini respondeu sem texto utilizável.".into());
    }
    Ok(text.join("\n"))
}

pub fn parse_openai_response(body: &str) -> Result<String, String> {
    let v: Value = serde_json::from_str(body)
        .map_err(|e| format!("Resposta inválida da API OpenAI-compatível: {}", e))?;
    if let Some(msg) = v.pointer("/error/message").and_then(Value::as_str) {
        return Err(format!("API retornou erro: {}", msg));
    }
    let content = v
        .pointer("/choices/0/message/content")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "API respondeu sem conteúdo em choices[0].message.content.".to_string())?;
    Ok(content.to_string())
}

fn clean_http_error(status: reqwest::StatusCode, body: &str) -> String {
    if let Ok(v) = serde_json::from_str::<Value>(body) {
        if let Some(msg) = v
            .pointer("/error/message")
            .and_then(Value::as_str)
            .or_else(|| v.get("error").and_then(Value::as_str))
        {
            return format!("HTTP {} — {}", status.as_u16(), msg);
        }
    }
    format!("HTTP {} ao consultar o provedor de IA", status.as_u16())
}

pub async fn run_completion(
    client: &reqwest::Client,
    provider: AiProvider,
    base_url: &str,
    model: &str,
    api_key: Option<&str>,
    prompt: &str,
) -> Result<String, String> {
    if provider == AiProvider::None {
        return Err("Nenhum provedor de IA configurado. Configure em Configurações.".into());
    }
    let base = validate_ai_base_url(base_url)?;
    let clean_base = base.as_str().trim_end_matches('/');
    let clean_model = model.trim();
    if clean_model.is_empty() {
        return Err("Informe o nome do modelo de IA nas Configurações.".into());
    }

    let timeout = Duration::from_secs(AI_REQUEST_TIMEOUT_SECS);

    match provider {
        AiProvider::None => unreachable!(),
        AiProvider::Ollama => {
            let endpoint = format!("{}/api/chat", clean_base);
            let payload = json!({
                "model": clean_model,
                "messages": [{ "role": "user", "content": prompt }],
                "stream": false
            });
            let resp = client
                .post(&endpoint)
                .timeout(timeout)
                .json(&payload)
                .send()
                .await
                .map_err(|e| format!("Não foi possível conectar ao Ollama ({}): {}", clean_base, e))?;
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            if !status.is_success() {
                return Err(clean_http_error(status, &body));
            }
            parse_ollama_response(&body)
        }
        AiProvider::Gemini => {
            let key = api_key
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "Chave de API do Gemini não configurada para esta origem.".to_string())?;
            let encoded_model = urlencoding::encode(clean_model);
            let endpoint = format!("{}/v1beta/models/{}:generateContent", clean_base, encoded_model);
            let payload = json!({
                "contents": [{ "parts": [{ "text": prompt }] }]
            });
            let resp = client
                .post(&endpoint)
                .timeout(timeout)
                .header("x-goog-api-key", key)
                .json(&payload)
                .send()
                .await
                .map_err(|e| format!("Erro de rede ao consultar Gemini: {}", e))?;
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            if !status.is_success() {
                return Err(clean_http_error(status, &body));
            }
            parse_gemini_response(&body)
        }
        AiProvider::OpenaiCompatible => {
            let endpoint = format!("{}/chat/completions", clean_base);
            let payload = json!({
                "model": clean_model,
                "messages": [{ "role": "user", "content": prompt }],
                "temperature": 0.3
            });
            let mut req = client.post(&endpoint).timeout(timeout).json(&payload);
            if let Some(key) = api_key.map(str::trim).filter(|s| !s.is_empty()) {
                req = req.header("Authorization", format!("Bearer {}", key));
            }
            let resp = req
                .send()
                .await
                .map_err(|e| format!("Erro de rede ao consultar API ({}): {}", clean_base, e))?;
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            if !status.is_success() {
                return Err(clean_http_error(status, &body));
            }
            parse_openai_response(&body)
        }
    }
}

pub async fn test_connection(
    client: &reqwest::Client,
    provider: AiProvider,
    base_url: &str,
    model: &str,
    api_key: Option<&str>,
) -> AiConnectionTestResult {
    let start = Instant::now();
    if provider == AiProvider::None {
        return AiConnectionTestResult {
            ok: false,
            message: "Selecione um provedor (Ollama, Gemini ou OpenAI compatível) para testar.".into(),
            latency_ms: 0,
        };
    }

    if provider == AiProvider::Ollama {
        let base = match validate_ai_base_url(base_url) {
            Ok(u) => u,
            Err(e) => {
                return AiConnectionTestResult {
                    ok: false,
                    message: e,
                    latency_ms: start.elapsed().as_millis() as u64,
                }
            }
        };
        let endpoint = format!("{}/api/tags", base.as_str().trim_end_matches('/'));
        let resp = match client
            .get(&endpoint)
            .timeout(Duration::from_secs(10))
            .send()
            .await
        {
            Ok(r) => r,
            Err(e) => {
                return AiConnectionTestResult {
                    ok: false,
                    message: format!("Ollama offline ou inacessível ({})", e),
                    latency_ms: start.elapsed().as_millis() as u64,
                }
            }
        };
        let latency_ms = start.elapsed().as_millis() as u64;
        if !resp.status().is_success() {
            return AiConnectionTestResult {
                ok: false,
                message: format!("Ollama retornou HTTP {}", resp.status().as_u16()),
                latency_ms,
            };
        }
        let body = resp.text().await.unwrap_or_default();
        let wanted = model.trim().to_lowercase();
        let model_found = serde_json::from_str::<Value>(&body)
            .ok()
            .and_then(|v| v.get("models").and_then(Value::as_array).cloned())
            .map(|arr| {
                arr.iter().any(|m| {
                    m.get("name")
                        .and_then(Value::as_str)
                        .map(|n| {
                            let low = n.to_lowercase();
                            low == wanted || low.starts_with(&format!("{}:", wanted))
                        })
                        .unwrap_or(false)
                })
            })
            .unwrap_or(false);

        return if model_found || wanted.is_empty() {
            AiConnectionTestResult {
                ok: true,
                message: format!("Conectado ao Ollama · modelo \"{}\" pronto", model.trim()),
                latency_ms,
            }
        } else {
            AiConnectionTestResult {
                ok: true,
                message: format!(
                    "Ollama conectado, mas modelo \"{}\" não encontrado localmente (rode `ollama pull {}`)",
                    model.trim(),
                    model.trim()
                ),
                latency_ms,
            }
        };
    }

    match run_completion(
        client,
        provider,
        base_url,
        model,
        api_key,
        "Responda apenas: OK",
    )
    .await
    {
        Ok(_) => AiConnectionTestResult {
            ok: true,
            message: format!("Conexão confirmada com modelo \"{}\"", model.trim()),
            latency_ms: start.elapsed().as_millis() as u64,
        },
        Err(err) => AiConnectionTestResult {
            ok: false,
            message: err,
            latency_ms: start.elapsed().as_millis() as u64,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validate_ai_base_url_allows_http_localhost_and_rejects_file_scheme() {
        assert!(validate_ai_base_url("http://localhost:11434").is_ok());
        assert!(validate_ai_base_url("https://api.openai.com/v1").is_ok());
        assert!(validate_ai_base_url("file:///etc/passwd").is_err());
        assert!(validate_ai_base_url("javascript:alert(1)").is_err());
        assert!(validate_ai_base_url("").is_err());
    }

    #[test]
    fn parses_ollama_gemini_and_openai_json_payloads() {
        let ollama = r#"{"message":{"role":"assistant","content":"Veredito Ollama: excelente."}}"#;
        assert_eq!(
            parse_ollama_response(ollama).unwrap(),
            "Veredito Ollama: excelente."
        );

        let gemini = r#"{"candidates":[{"content":{"parts":[{"text":"Parte 1."},{"text":"Parte 2."}]}}]}"#;
        assert_eq!(parse_gemini_response(gemini).unwrap(), "Parte 1.\nParte 2.");

        let openai = r#"{"choices":[{"message":{"role":"assistant","content":"Resposta OpenAI."}}]}"#;
        assert_eq!(parse_openai_response(openai).unwrap(), "Resposta OpenAI.");

        assert!(parse_ollama_response("{}").is_err());
        assert!(parse_gemini_response(r#"{"candidates":[]}"#).is_err());
        assert!(parse_openai_response(r#"{"choices":[]}"#).is_err());
    }
}

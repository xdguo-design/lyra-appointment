package com.company.appointment.ehr;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLParameters;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.security.cert.X509Certificate;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * 线上 EHR 平台 HTTP 客户端。
 * 所有患者、就诊、医嘱、工作组、住院床位与入院申请均通过此客户端实时访问线上 EHR。
 */
@Component
public class EhrClient {

    private static final Logger log = LoggerFactory.getLogger(EhrClient.class);

    private final EhrProperties props;
    private final ObjectMapper mapper;
    private final HttpClient httpClient;

    public EhrClient(EhrProperties props, ObjectMapper mapper) {
        this.props = props;
        this.mapper = mapper;
        this.httpClient = buildClient(props);
    }

    private static HttpClient buildClient(EhrProperties props) {
        HttpClient.Builder builder = HttpClient.newBuilder()
                .connectTimeout(Duration.ofMillis(props.getTimeoutMs()));
        if (props.isInsecureSsl()) {
            try {
                TrustManager[] trustAll = new TrustManager[]{
                        new X509TrustManager() {
                            public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
                            public void checkClientTrusted(X509Certificate[] certs, String authType) {}
                            public void checkServerTrusted(X509Certificate[] certs, String authType) {}
                        }
                };
                SSLContext sc = SSLContext.getInstance("TLS");
                sc.init(null, trustAll, new SecureRandom());
                SSLParameters sslParams = new SSLParameters();
                sslParams.setEndpointIdentificationAlgorithm("");
                builder.sslContext(sc).sslParameters(sslParams);
            } catch (Exception e) {
                throw new IllegalStateException("初始化 EHR HTTPS 客户端失败", e);
            }
        }
        return builder.build();
    }

    public String baseUrl() {
        String raw = props.getBaseUrl() == null ? "" : props.getBaseUrl().trim();
        while (raw.endsWith("/")) {
            raw = raw.substring(0, raw.length() - 1);
        }
        return raw;
    }

    public String currentToken() {
        if (RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes attrs) {
            HttpServletRequest req = attrs.getRequest();
            String token = req.getHeader("X-Auth-Token");
            if (token != null && !token.isBlank()) {
                return token.trim();
            }
        }
        return null;
    }

    public String requireToken() {
        String token = currentToken();
        if (token == null || token.isBlank()) {
            throw new EhrUnauthorizedException("请先登录线上 EHR 平台");
        }
        return token;
    }

    public JsonNode login(String username, String password, boolean rememberMe) {
        return send("POST", "/api/v1/auth/login", Map.of(
                "username", username,
                "password", password,
                "rememberMe", rememberMe
        ), null, false, false);
    }

    public JsonNode me(String token) {
        return send("GET", "/api/v1/auth/me", null, token, false, false);
    }

    public JsonNode get(String path) {
        return send("GET", path, null, requireToken(), false, false);
    }

    public JsonNode getOptional(String path) {
        return send("GET", path, null, requireToken(), false, true);
    }

    public JsonNode get(String path, String token) {
        return send("GET", path, null, token, false, false);
    }

    public JsonNode post(String path, Object body) {
        return send("POST", path, body, requireToken(), true, false);
    }

    public JsonNode post(String path, Object body, String token, boolean withIdempotencyKey) {
        return send("POST", path, body, token, withIdempotencyKey, false);
    }

    public <T> List<T> getList(String path, TypeReference<List<T>> typeRef) {
        JsonNode data = get(path);
        if (data == null || data.isNull()) {
            return List.of();
        }
        if (data.isArray()) {
            return mapper.convertValue(data, typeRef);
        }
        if (data.has("items") && data.get("items").isArray()) {
            return mapper.convertValue(data.get("items"), typeRef);
        }
        return List.of();
    }

    public static String encode(String value) {
        return URLEncoder.encode(value == null ? "" : value, StandardCharsets.UTF_8);
    }

    private JsonNode send(String method, String path, Object body, String token, boolean withIdempotencyKey, boolean allowNotFound) {
        String normPath = path.startsWith("/") ? path : "/" + path;
        String url = baseUrl() + normPath;
        try {
            HttpRequest.Builder req = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .timeout(Duration.ofMillis(props.getTimeoutMs()))
                    .header("Accept", "application/json")
                    .header("Content-Type", "application/json");
            if (token != null && !token.isBlank()) {
                req.header("X-Auth-Token", token);
            }
            if (withIdempotencyKey) {
                req.header("Idempotency-Key", "appt-" + UUID.randomUUID());
            }
            if ("POST".equals(method)) {
                String json = body == null ? "{}" : mapper.writeValueAsString(body);
                req.POST(HttpRequest.BodyPublishers.ofString(json, StandardCharsets.UTF_8));
            } else {
                req.GET();
            }

            HttpResponse<String> resp = httpClient.send(req.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            int status = resp.statusCode();
            String raw = resp.body() == null ? "" : resp.body();

            if (allowNotFound && (status == 404 || status == 405)) {
                return null;
            }

            if (status == 401) {
                log.warn("EHR {} {} -> 401: {}", method, normPath, raw);
                // 仅当认证接口本身返回 401 或令牌确已失效时才触发重新登录
                if (normPath.startsWith("/api/v1/auth/") || !isSessionAlive(token)) {
                    throw new EhrUnauthorizedException(extractMessage(raw, "线上 EHR 登录已过期或未授权，请重新登录"));
                }
                throw new IllegalStateException("线上 EHR 接口 " + normPath + " 返回 401（当前账号可能缺少该模块权限或该服务未同步会话）：" + extractMessage(raw, "未授权"));
            }

            JsonNode root = raw.isBlank() ? null : mapper.readTree(raw);
            if (status >= 400) {
                log.warn("EHR {} {} -> {}: {}", method, normPath, status, raw);
                throw new IllegalStateException("线上 EHR 接口 " + normPath + " 失败 (" + status + ")：" + extractMessage(raw, "请求失败"));
            }
            if (root != null && root.has("success")) {
                if (!root.get("success").asBoolean()) {
                    String msg = root.hasNonNull("message") ? root.get("message").asText() : "线上 EHR 返回错误";
                    String code = root.hasNonNull("code") ? root.get("code").asText() : "";
                    log.warn("EHR {} {} -> business error [{}]: {}", method, normPath, code, msg);
                    if ("UNAUTHORIZED".equalsIgnoreCase(code) && (normPath.startsWith("/api/v1/auth/") || !isSessionAlive(token))) {
                        throw new EhrUnauthorizedException(msg);
                    }
                    throw new IllegalStateException("线上 EHR (" + normPath + ")：" + msg);
                }
                return root.get("data");
            }
            return root;
        } catch (EhrUnauthorizedException | IllegalStateException e) {
            throw e;
        } catch (Exception e) {
            log.error("EHR {} {} failed: {}", method, normPath, e.getMessage());
            throw new IllegalStateException("连接线上 EHR 平台失败 (" + baseUrl() + "): " + e.getMessage(), e);
        }
    }

    private boolean isSessionAlive(String token) {
        if (token == null || token.isBlank()) return false;
        try {
            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create(baseUrl() + "/api/v1/auth/me"))
                    .timeout(Duration.ofMillis(props.getTimeoutMs()))
                    .header("Accept", "application/json")
                    .header("X-Auth-Token", token)
                    .GET()
                    .build();
            HttpResponse<String> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            return resp.statusCode() == 200;
        } catch (Exception e) {
            return false;
        }
    }

    private String extractMessage(String raw, String fallback) {
        if (raw == null || raw.isBlank()) return fallback;
        try {
            JsonNode node = mapper.readTree(raw);
            if (node.hasNonNull("message") && !node.get("message").asText().isBlank()) {
                return node.get("message").asText();
            }
        } catch (Exception ignored) {
        }
        return fallback;
    }
}

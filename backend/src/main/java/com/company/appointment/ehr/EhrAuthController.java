package com.company.appointment.ehr;

import com.company.appointment.common.ApiResult;
import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.web.bind.annotation.*;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/ehr")
@CrossOrigin(origins = "*")
public class EhrAuthController {

    private final EhrClient ehr;

    public EhrAuthController(EhrClient ehr) {
        this.ehr = ehr;
    }

    public record LoginBody(String username, String password, boolean rememberMe) {}

    @GetMapping("/config")
    public ApiResult<Map<String, Object>> config() {
        return ApiResult.ok(Map.of("baseUrl", ehr.baseUrl()));
    }

    @PostMapping("/auth/login")
    public ApiResult<JsonNode> login(@RequestBody LoginBody body) {
        return ApiResult.ok(ehr.login(body.username(), body.password(), body.rememberMe()));
    }

    @GetMapping("/auth/me")
    public ApiResult<JsonNode> me(@RequestHeader(value = "X-Auth-Token", required = false) String token) {
        if (token == null || token.isBlank()) {
            throw new EhrUnauthorizedException("未提供 EHR 访问令牌");
        }
        return ApiResult.ok(ehr.me(token.trim()));
    }

    @PostMapping("/auth/logout")
    public ApiResult<Void> logout(@RequestHeader(value = "X-Auth-Token", required = false) String token) {
        if (token != null && !token.isBlank()) {
            try {
                ehr.post("/api/v1/auth/logout", null, token.trim(), false);
            } catch (Exception ignored) {
            }
        }
        return ApiResult.ok(null);
    }

    @GetMapping("/workgroups")
    public ApiResult<List<Map<String, Object>>> workgroups(
            @RequestParam(required = false) String careSetting,
            @RequestParam(required = false) String kind) {
        JsonNode data = ehr.get("/api/v1/workgroups?status=ACTIVE");
        JsonNode items = data != null && data.has("items") ? data.get("items") : data;
        List<Map<String, Object>> result = new ArrayList<>();
        if (items != null && items.isArray()) {
            for (JsonNode n : items) {
                String cs = text(n, "careSetting");
                String wk = text(n, "workgroupKind");
                if (careSetting != null && !careSetting.isBlank() && !careSetting.equalsIgnoreCase(cs)) {
                    continue;
                }
                if (kind != null && !kind.isBlank() && !kind.equalsIgnoreCase(wk)) {
                    continue;
                }
                Map<String, Object> row = new LinkedHashMap<>();
                row.put("workgroupCode", text(n, "workgroupCode"));
                row.put("workgroupName", text(n, "workgroupName"));
                row.put("careSetting", cs);
                row.put("workgroupKind", wk);
                row.put("defaultInpatientWardCode", text(n, "defaultInpatientWardCode"));
                result.add(row);
            }
        }
        return ApiResult.ok(result);
    }

    private static String text(JsonNode n, String field) {
        return n != null && n.hasNonNull(field) ? n.get(field).asText() : "";
    }
}

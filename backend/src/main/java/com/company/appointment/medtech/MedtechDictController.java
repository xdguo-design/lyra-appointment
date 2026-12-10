package com.company.appointment.medtech;

import com.company.appointment.common.ApiResult;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 预约功能维护（设备类型 → 检查部位 / 检查方法 三级字典）。
 *
 * <p>契约对齐 EHR {@code /api/v1/medtech-dict/**}：部位/方法登记值域供服务组
 * appointMode=POSITION/METHOD 算占号单元。独立平台不接角色鉴权（访问已由 nginx IP 白名单兜住）。
 */
@RestController
@RequestMapping("/api/v1/medtech-dict")
@CrossOrigin(origins = "*")
public class MedtechDictController {

    private final MedtechScheduleStore store;

    public MedtechDictController(MedtechScheduleStore store) {
        this.store = store;
    }

    @GetMapping("/device-types")
    public ApiResult<Map<String, Object>> deviceTypes() {
        List<Map<String, Object>> rows = new ArrayList<>();
        for (MedtechScheduleStore.DeviceType type : store.listDeviceTypes()) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("typeCode", type.typeCode);
            row.put("typeName", type.typeName);
            row.put("enabled", type.enabled);
            rows.add(row);
        }
        return ApiResult.ok(Map.of("rows", rows));
    }

    @GetMapping("/device-types/{typeCode}")
    public ResponseEntity<ApiResult<Map<String, Object>>> deviceDetail(@PathVariable String typeCode) {
        MedtechScheduleStore.DeviceType type = store.findDeviceType(typeCode).orElse(null);
        if (type == null) {
            return ResponseEntity.status(404).body(ApiResult.fail("NOT_FOUND", "设备类型不存在：" + typeCode));
        }
        Map<String, Object> typeRow = new LinkedHashMap<>();
        typeRow.put("typeCode", type.typeCode);
        typeRow.put("typeName", type.typeName);
        typeRow.put("enabled", type.enabled);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("type", typeRow);
        result.put("positions", entryRows(store.listPositions(typeCode), true));
        result.put("methods", entryRows(store.listMethods(typeCode), false));
        return ResponseEntity.ok(ApiResult.ok(result));
    }

    public record DeviceTypeRequest(String typeCode, String typeName, Boolean enabled) {}

    @PostMapping("/device-types")
    public ResponseEntity<ApiResult<Map<String, Object>>> saveDeviceType(@RequestBody DeviceTypeRequest request) {
        String code = request.typeCode() == null ? "" : request.typeCode().trim();
        String name = request.typeName() == null ? "" : request.typeName().trim();
        if (code.isEmpty()) {
            return ResponseEntity.badRequest().body(ApiResult.fail("VALIDATION_FAILED", "设备类型编码不能为空"));
        }
        if (code.length() > 32) {
            return ResponseEntity.badRequest().body(ApiResult.fail("VALIDATION_FAILED", "设备类型编码最长 32 字符"));
        }
        if (name.isEmpty()) {
            return ResponseEntity.badRequest().body(ApiResult.fail("VALIDATION_FAILED", "设备类型名称不能为空"));
        }
        if (name.length() > 64) {
            return ResponseEntity.badRequest().body(ApiResult.fail("VALIDATION_FAILED", "设备类型名称最长 64 字符"));
        }
        MedtechScheduleStore.DeviceType saved = store.saveDeviceType(code, name, request.enabled());
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("typeCode", saved.typeCode);
        row.put("typeName", saved.typeName);
        row.put("enabled", saved.enabled);
        return ResponseEntity.ok(ApiResult.ok(row));
    }

    @GetMapping("/device-types/{typeCode}/positions")
    public ResponseEntity<ApiResult<Map<String, Object>>> positions(@PathVariable String typeCode) {
        if (store.findDeviceType(typeCode).isEmpty()) {
            return ResponseEntity.status(404).body(ApiResult.fail("NOT_FOUND", "设备类型不存在：" + typeCode));
        }
        return ResponseEntity.ok(ApiResult.ok(Map.of("rows", entryRows(store.listPositions(typeCode), true))));
    }

    @GetMapping("/device-types/{typeCode}/methods")
    public ResponseEntity<ApiResult<Map<String, Object>>> methods(@PathVariable String typeCode) {
        if (store.findDeviceType(typeCode).isEmpty()) {
            return ResponseEntity.status(404).body(ApiResult.fail("NOT_FOUND", "设备类型不存在：" + typeCode));
        }
        return ResponseEntity.ok(ApiResult.ok(Map.of("rows", entryRows(store.listMethods(typeCode), false))));
    }

    public record DictEntryRequest(String entryCode, String entryName, Boolean enabled) {}

    @PostMapping("/device-types/{typeCode}/positions")
    public ResponseEntity<ApiResult<Map<String, Object>>> savePosition(@PathVariable String typeCode,
                                                                      @RequestBody DictEntryRequest request) {
        return saveEntry(true, typeCode, request);
    }

    @PostMapping("/device-types/{typeCode}/methods")
    public ResponseEntity<ApiResult<Map<String, Object>>> saveMethod(@PathVariable String typeCode,
                                                                    @RequestBody DictEntryRequest request) {
        return saveEntry(false, typeCode, request);
    }

    @DeleteMapping("/device-types/{typeCode}/positions/{positionCode}")
    public ResponseEntity<ApiResult<Map<String, Object>>> deletePosition(@PathVariable String typeCode,
                                                                         @PathVariable String positionCode) {
        return deleteEntry(true, typeCode, positionCode);
    }

    @DeleteMapping("/device-types/{typeCode}/methods/{methodCode}")
    public ResponseEntity<ApiResult<Map<String, Object>>> deleteMethod(@PathVariable String typeCode,
                                                                       @PathVariable String methodCode) {
        return deleteEntry(false, typeCode, methodCode);
    }

    private ResponseEntity<ApiResult<Map<String, Object>>> saveEntry(boolean position, String typeCode,
                                                                    DictEntryRequest request) {
        if (store.findDeviceType(typeCode).isEmpty()) {
            return ResponseEntity.status(404).body(ApiResult.fail("NOT_FOUND", "设备类型不存在：" + typeCode));
        }
        String label = position ? "部位" : "方法";
        String code = request.entryCode() == null ? "" : request.entryCode().trim();
        String name = request.entryName() == null ? "" : request.entryName().trim();
        if (code.isEmpty()) {
            return ResponseEntity.badRequest().body(ApiResult.fail("VALIDATION_FAILED", label + "编码不能为空"));
        }
        if (code.length() > 32) {
            return ResponseEntity.badRequest().body(ApiResult.fail("VALIDATION_FAILED", label + "编码最长 32 字符"));
        }
        if (name.isEmpty()) {
            return ResponseEntity.badRequest().body(ApiResult.fail("VALIDATION_FAILED", label + "名称不能为空"));
        }
        if (name.length() > 64) {
            return ResponseEntity.badRequest().body(ApiResult.fail("VALIDATION_FAILED", label + "名称最长 64 字符"));
        }
        MedtechScheduleStore.DictEntry saved = store.saveEntry(position, typeCode, code, name, request.enabled());
        return ResponseEntity.ok(ApiResult.ok(entryRow(saved, position)));
    }

    private ResponseEntity<ApiResult<Map<String, Object>>> deleteEntry(boolean position, String typeCode, String code) {
        if (store.findDeviceType(typeCode).isEmpty()) {
            return ResponseEntity.status(404).body(ApiResult.fail("NOT_FOUND", "设备类型不存在：" + typeCode));
        }
        if (!store.deleteEntry(position, typeCode, code)) {
            return ResponseEntity.status(404)
                    .body(ApiResult.fail("NOT_FOUND", (position ? "部位" : "方法") + "不存在：" + code));
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("removed", true);
        result.put("reply", "已删除" + (position ? "部位 " : "方法 ") + code + "。");
        return ResponseEntity.ok(ApiResult.ok(result));
    }

    private static List<Map<String, Object>> entryRows(List<MedtechScheduleStore.DictEntry> entries, boolean position) {
        return entries.stream().map(entry -> entryRow(entry, position)).toList();
    }

    private static Map<String, Object> entryRow(MedtechScheduleStore.DictEntry entry, boolean position) {
        Map<String, Object> row = new LinkedHashMap<>();
        if (position) {
            row.put("deviceCode", "");
            row.put("positionCode", entry.code);
            row.put("positionName", entry.name);
        } else {
            row.put("deviceCode", "");
            row.put("methodCode", entry.code);
            row.put("methodName", entry.name);
        }
        row.put("enabled", entry.enabled);
        return row;
    }
}

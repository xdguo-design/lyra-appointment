package com.company.appointment.common;

import java.time.Instant;

/**
 * 统一 API 响应信封，与 EHR 平台 ApiResult 契约保持一致。
 */
public record ApiResult<T>(
    boolean success,
    T data,
    String code,
    String message,
    Instant timestamp
) {
    public static <T> ApiResult<T> ok(T data) {
        return new ApiResult<>(true, data, "OK", null, Instant.now());
    }

    public static <T> ApiResult<T> fail(String code, String message) {
        return new ApiResult<>(false, null, code, message, Instant.now());
    }
}

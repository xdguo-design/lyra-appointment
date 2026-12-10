package com.company.appointment.ehr;

import com.company.appointment.common.ApiResult;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@RestControllerAdvice
public class EhrExceptionHandler {

    @ExceptionHandler(EhrUnauthorizedException.class)
    public ResponseEntity<ApiResult<Void>> handleUnauthorized(EhrUnauthorizedException ex) {
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                .body(ApiResult.fail("EHR_AUTH_REQUIRED", ex.getMessage()));
    }

    // EhrClient 对上游 4xx/5xx、连不通等情况抛 IllegalStateException，
    // 必须把原始原因带回前端，否则登录框只显示无意义的“请求失败 (500)”。
    @ExceptionHandler(IllegalStateException.class)
    public ResponseEntity<ApiResult<Void>> handleUpstreamFailure(IllegalStateException ex) {
        return ResponseEntity.status(HttpStatus.BAD_GATEWAY)
                .body(ApiResult.fail("EHR_UPSTREAM_ERROR", ex.getMessage()));
    }
}

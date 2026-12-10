package com.company.appointment.ehr;

public class EhrUnauthorizedException extends RuntimeException {
    public EhrUnauthorizedException(String message) {
        super(message);
    }
}

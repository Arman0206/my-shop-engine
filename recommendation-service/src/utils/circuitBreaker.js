// Consecutive-failure circuit breaker: closed -> open -> half-open (one probe) -> closed.
class CircuitOpenError extends Error {
    constructor(name) {
        super(`${name} circuit open`);
        this.name = "CircuitOpenError";
        this.statusCode = 503;
        this.circuitOpen = true;
    }
}

class CircuitBreaker {
    constructor({ name, failureThreshold = 5, resetMs = 10000, isFailure = () => true, now = Date.now, onState = () => {}, onReject = () => {} }) {
        Object.assign(this, { name, failureThreshold, resetMs, isFailure, now, onState, onReject });
        this.state = "closed";
        this.failures = 0;
        this.openedAt = 0;
        this.probing = false;
    }

    _set(state) {
        if (this.state !== state) { this.state = state; this.onState(state); }
    }

    async exec(fn) {
        if (this.state === "open") {
            if (this.now() - this.openedAt < this.resetMs) { this.onReject(); throw new CircuitOpenError(this.name); }
            this._set("half-open");
        }
        if (this.state === "half-open") {
            if (this.probing) { this.onReject(); throw new CircuitOpenError(this.name); }
            this.probing = true;
        }
        try {
            const result = await fn();
            this._success();
            return result;
        } catch (error) {
            if (this.isFailure(error)) this._failure(); else this._success(); // 404 etc: the dependency answered
            throw error;
        } finally {
            this.probing = false;
        }
    }

    _success() { this.failures = 0; this._set("closed"); }

    _failure() {
        this.failures++;
        if (this.state === "half-open" || this.failures >= this.failureThreshold) {
            this.openedAt = this.now();
            this._set("open");
        }
    }
}

module.exports = { CircuitBreaker, CircuitOpenError };

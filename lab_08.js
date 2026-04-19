class AuthProxy {
  constructor(baseUrl, options = {}) {
    this.baseUrl = baseUrl;
    this.options = options;
    this.strategy = null;
  }

  async request(path, options = {}) {
    const url = `${this.baseUrl}${path}`;
    const headers = { ...options.headers };

    if (this.strategy) {
      const authHeaders = await this.strategy.getHeaders();
      Object.assign(headers, authHeaders);
    }

    const response = await fetch(url, { ...options, headers });

    if (!response.ok) {
      throw new Error(`request failed: ${response.status} ${response.statusText}`);
    }

    return response.json();
  }

  get(path, options = {}) {
    return this.request(path, { ...options, method: "GET" });
  }

  post(path, body, options = {}) {
    return this.request(path, {
      ...options,
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json", ...options.headers }
    });
  }
}

class ApiKeyStrategy {
  constructor(apiKey, headerName = "X-API-Key") {
    this.apiKey = apiKey;
    this.headerName = headerName;
  }

  async getHeaders() {
    return { [this.headerName]: this.apiKey };
  }
}

class JwtStrategy {
  constructor(token) {
    this.token = token;
  }

  async getHeaders() {
    return { Authorization: `Bearer ${this.token}` };
  }
}

class OAuthStrategy {
  constructor(clientId, clientSecret, tokenUrl) {
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.tokenUrl = tokenUrl;
    this.accessToken = null;
    this.expiresAt = null;
  }

  async fetchToken() {
    const response = await fetch(this.tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: this.clientId,
        client_secret: this.clientSecret
      })
    });

    const data = await response.json();
    this.accessToken = data.access_token;
    this.expiresAt = Date.now() + data.expires_in * 1000;
  }

  async getHeaders() {
    if (!this.accessToken || Date.now() >= this.expiresAt) {
      await this.fetchToken();
    }
    return { Authorization: `Bearer ${this.accessToken}` };
  }
}

class RateLimiter {
  constructor(maxRequests, windowMs) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
    this.requests = [];
  }

  async throttle() {
    const now = Date.now();
    this.requests = this.requests.filter(t => now - t < this.windowMs);

    if (this.requests.length >= this.maxRequests) {
      const oldest = this.requests[0];
      const waitMs = this.windowMs - (now - oldest);
      await new Promise(resolve => setTimeout(resolve, waitMs));
      return this.throttle();
    }

    this.requests.push(now);
  }
}

class RateLimitedProxy extends AuthProxy {
  constructor(baseUrl, options = {}) {
    super(baseUrl, options);
    this.rateLimiter = new RateLimiter(
      options.maxRequests || 10,
      options.windowMs || 1000
    );
  }

  async request(path, options = {}) {
    await this.rateLimiter.throttle();
    return super.request(path, options);
  }
}

class LoggingProxy extends RateLimitedProxy {
  constructor(baseUrl, options = {}) {
    super(baseUrl, options);
    this.logs = [];
  }

  async request(path, options = {}) {
    const start = Date.now();
    const entry = {
      path,
      method: options.method || "GET",
      timestamp: new Date().toISOString()
    };

    try {
      const result = await super.request(path, options);
      entry.status = "success";
      entry.duration = Date.now() - start;
      this.logs.push(entry);
      return result;
    } catch (err) {
      entry.status = "error";
      entry.error = err.message;
      entry.duration = Date.now() - start;
      this.logs.push(entry);
      throw err;
    }
  }

  setStrategy(strategy) {
    this.strategy = strategy;
  }

  getLogs() {
    return this.logs;
  }
}

const proxy = new LoggingProxy("https://api.example.com", {
  maxRequests: 5,
  windowMs: 1000
});

proxy.setStrategy(new ApiKeyStrategy("my-secret-key"));
proxy.get("/users").then(data => console.log(data)).catch(err => console.log(err.message));

proxy.setStrategy(new JwtStrategy("my.jwt.token"));
proxy.get("/profile").then(data => console.log(data)).catch(err => console.log(err.message));

proxy.setStrategy(new OAuthStrategy("client_id", "client_secret", "https://auth.example.com/token"));
proxy.get("/orders").then(data => console.log(data)).catch(err => console.log(err.message));

setTimeout(() => console.log(proxy.getLogs()), 2000);
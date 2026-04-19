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
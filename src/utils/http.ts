import axios from 'axios';
import type { MiAccount } from '../mi/typing.js';

const _baseConfig: any = {
  proxy: false,
  decompress: true,
  headers: {
    'Accept-Encoding': 'gzip, deflate',
    'Content-Type': 'application/x-www-form-urlencoded',
    'User-Agent':
      'Dalvik/2.1.0 (Linux; U; Android 10; RMX2111 Build/QP1A.190711.020) APP/xiaomi.mico APPV/2004040 MK/Uk1YMjExMQ== PassportSDK/3.8.3 passport-ui/3.8.3',
  },
};

const _http = axios.create(_baseConfig);

interface HttpError {
  isError: true;
  error: any;
  code: string;
  message: string;
}

type RequestConfig = any & {
  account?: MiAccount;
  setAccount?: (newAccount: any) => void;
  rawResponse?: boolean;
  cookies?: Record<string, string | number | boolean | undefined>;
};

_http.interceptors.response.use(
  (res: any) => {
    if (res.config.rawResponse) {
      return res;
    }
    return res.data;
  },
  async (err) => {
    const request = {
      method: String(err.config?.method ?? 'unknown').toUpperCase(),
      endpoint: safeEndpoint(err.config?.url),
    };
    const response = !err.response
      ? undefined
      : {
          status: err.response.status,
        };
    return {
      isError: true,
      code: safeErrorCode(err.response?.status ?? err.code),
      message: 'Xiaomi request failed',
      error: { request, response },
    };
  },
);

class HTTPClient {
  // 默认 5 秒超时
  timeout = 5 * 1000;

  async get<T = any>(
    url: string,
    _query?: Record<string, string | number | boolean | undefined> | RequestConfig,
    _config?: RequestConfig,
  ): Promise<T | HttpError> {
    let query = _query;
    let config = _config;
    if (_config === undefined) {
      config = _query;
      query = undefined;
    }
    return _http.get<T>(HTTPClient.buildURL(url, query), HTTPClient.buildConfig(config)) as any;
  }

  async post<T = any>(url: string, data?: any, config?: RequestConfig): Promise<T | HttpError> {
    return _http.post<T>(url, data, HTTPClient.buildConfig(config)) as any;
  }

  static buildURL = (url: string, query?: Record<string, any>) => {
    const _url = new URL(url);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (isNotEmpty(value)) {
        _url.searchParams.append(key, value.toString());
      }
    }
    return _url.href;
  };

  static buildConfig = (config?: RequestConfig) => {
    if (config?.cookies) {
      config.headers = {
        ...config.headers,
        Cookie: Object.entries(config.cookies)
          .map(([key, value]) => `${key}=${value == null ? '' : value.toString()};`)
          .join(' '),
      };
    }
    if (config && !config.timeout) {
      config.timeout = Http.timeout; // 默认超时时间为 5 秒
    }
    return config;
  };
}

export const Http = new HTTPClient();

function isNotEmpty(value: any): boolean {
  return value !== null && value !== undefined && value !== '';
}

function safeEndpoint(value: unknown): string {
  try {
    const url = new URL(String(value));
    return `${url.origin}${url.pathname}`;
  } catch {
    return 'unknown';
  }
}

function safeErrorCode(value: unknown): string {
  const code = String(value ?? 'UNKNOWN');
  return /^[A-Za-z0-9_-]{1,64}$/.test(code) ? code : 'UNKNOWN';
}

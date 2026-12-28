'use strict';

// 业务错误：携带 HTTP 状态码，由请求入口统一转换为 JSON 错误响应。

class AppError extends Error {
    constructor(message, status) {
        super(message);
        this.status = status || 400;
    }
}

module.exports = { AppError };

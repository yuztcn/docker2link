// 后端接口请求封装：统一处理 JSON 解析与错误提示。

export function request(method, path, body) {
  const opts = { method: method, headers: { Accept: 'application/json' }, cache: 'no-store' };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  return fetch(path, opts).then(function (resp) {
    return resp.text().then(function (text) {
      let data = null;
      try { data = JSON.parse(text); } catch (e) { data = null; }
      if (!resp.ok || !data || data.ok === false) {
        const msg = (data && data.error) || ('请求失败（' + resp.status + '）');
        throw new Error(msg);
      }
      return data;
    });
  }, function () {
    throw new Error('无法连接应用服务，请确认应用正在运行');
  });
}

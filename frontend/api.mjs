export async function api(path, options = {}) {
  const { method = 'GET', json, file } = options;
  const request = { method };
  if (json !== undefined) {
    request.headers = { 'Content-Type': 'application/json' };
    request.body = JSON.stringify(json);
  } else if (file) {
    request.headers = { 'Content-Type': 'application/octet-stream' };
    request.body = file;
  }
  const response = await fetch(`/api/${path}`, request);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Không thể kết nối đến hệ thống.');
  return data;
}

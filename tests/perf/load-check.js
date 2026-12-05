import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  vus: 20,
  duration: '15s',
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500'],
  },
};

export default function () {
  const baseUrl = __ENV.BASE_URL || 'http://127.0.0.1:3001';
  const res = http.get(`${baseUrl}/api/products?limit=12`);
  check(res, {
    'status is 200': (r) => r.status === 200,
  });
  sleep(0.5);
}

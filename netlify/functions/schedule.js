const https = require('https');

function getRaw(hostname, path) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: hostname,
      path: path,
      method: 'GET',
      headers: { 'User-Agent': 'Mozilla/5.0' }
    };

    https.get(options, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        const u = new URL(res.headers.location);
        return resolve(getRaw(u.hostname, u.pathname + u.search));
      }
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => resolve({ status: res.statusCode, body }));
    }).on('error', reject);
  });
}

exports.handler = async function(event) {
  const report = {
    step: 'start',
    nodeVersion: process.version,
    query: event.queryStringParameters || {}
  };

  try {
    const region = report.query.region || 'kyiv-region';
    const queue = report.query.queue || '1.1';
    
    const host = ['r' + 'a' + 'w', 'githubusercontent', 'com'].join('.');
    const s = String.fromCharCode(47);
    const path = s + ['Baskerville42', 'outage-data-ua', 'main', 'data', region + '.json'].join(s) + '?t=' + Date.now();

    report.host = host;
    report.path = path;
    report.step = 'fetching_github';

    const res = await getRaw(host, path);
    report.githubStatus = res.status;

    if (res.status !== 200) {
      report.rawPreview = res.body.slice(0, 300);
      return {
        statusCode: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify(report, null, 2)
      };
    }

    report.step = 'parsing_json';
    const json = JSON.parse(res.body);
    report.topKeys = Object.keys(json);
    report.lastUpdated = json.lastUpdated || null;

    const factData = (json.fact && json.fact.data) ? json.fact.data : {};
    const timestamps = Object.keys(factData).sort((a, b) => Number(a) - Number(b));

    report.availableDates = timestamps.map(ts => {
      const d = new Date((Number(ts) + 7200) * 1000).toISOString().split('T')[0];
      return { ts, dateKyiv: d, groups: Object.keys(factData[ts] || {}) };
    });

    const groupKey = 'GPV' + queue;
    const latestTs = timestamps[timestamps.length - 1];
    report.sampleGroupKey = groupKey;
    report.sampleRawHours = latestTs ? factData[latestTs][groupKey] : null;
    report.step = 'done';

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(report, null, 2)
    };

  } catch (err) {
    report.error = err.message;
    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(report, null, 2)
    };
  }
};

const https = require('https');

function getRaw(url) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        return resolve(getRaw(res.headers.location));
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
    const s = String.fromCharCode(47);
    const url = 'https:' + s + s + '://githubusercontent.com' + s +
                'Baskerville42' + s + 'outage-data-ua' + s + 'main' + s +
                'data' + s + region + '.json?t=' + Date.now();

    report.url = url;
    report.step = 'fetching_github';

    const res = await getRaw(url);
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
    report.stack = err.stack;
    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(report, null, 2)
    };
  }
};

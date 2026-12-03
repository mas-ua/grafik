const https = require('https');

function fetchUrl(url) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'Node' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        return resolve(fetchUrl(res.headers.location));
      }
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => resolve({ status: res.statusCode, text: data }));
    }).on('error', reject);
  });
}

exports.handler = async function(event) {
  try {
    const params = event.queryStringParameters || {};
    const region = params.region || 'kyiv-region';
    const queue = params.queue || '1.1';

    const s = String.fromCharCode(47);
    const url = 'https:' + s + s + '://githubusercontent.com' + s +
                'Baskerville42' + s + 'outage-data-ua' + s + 'main' + s +
                'data' + s + region + '.json?t=' + Date.now();

    const resp = await fetchUrl(url);
    if (resp.status !== 200) {
      return {
        statusCode: 500,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ error: 'GitHub ответил кодом ' + resp.status + ' по адресу ' + url })
      };
    }

    const rawData = JSON.parse(resp.text);
    const factData = (rawData.fact && rawData.fact.data) ? rawData.fact.data : {};
    const timestamps = Object.keys(factData).sort((a, b) => Number(a) - Number(b));

    const unixToKyivDate = (unixSec) => {
      const d = new Date((Number(unixSec) + 7200) * 1000);
      return d.toISOString().split('T')[0];
    };

    const nowSec = Math.floor(Date.now() / 1000);
    const todayStr = unixToKyivDate(nowSec);
    const tomorrowStr = unixToKyivDate(nowSec + 86400);
    const groupKey = 'GPV' + queue;

    let todayHours = null;
    let tomorrowHours = null;

    for (let i = 0; i < timestamps.length; i++) {
      const ts = timestamps[i];
      const dStr = unixToKyivDate(ts);
      if (dStr === todayStr) todayHours = factData[ts][groupKey];
      if (dStr === tomorrowStr) tomorrowHours = factData[ts][groupKey];
    }

    const parseDtek = (hoursObj) => {
      if (!hoursObj) return { planned: [], possible: [] };
      const halfHours = [];
      for (let h = 1; h <= 24; h++) {
        const val = hoursObj[String(h)] || 'yes';
        const s1 = String(h - 1).padStart(2, '0') + ':00';
        const mid = String(h - 1).padStart(2, '0') + ':30';
        const e2 = h === 24 ? '24:00' : String(h).padStart(2, '0') + ':00';

        let h1 = 'on', h2 = 'on';
        if (val === 'no') { h1 = 'planned'; h2 = 'planned'; }
        else if (val === 'first') { h1 = 'planned'; }
        else if (val === 'second') { h2 = 'planned'; }
        else if (val === 'maybe') { h1 = 'possible'; h2 = 'possible'; }
        else if (val === 'mfirst') { h1 = 'possible'; }
        else if (val === 'msecond') { h2 = 'possible'; }

        halfHours.push({ start: s1, end: mid, type: h1 });
        halfHours.push({ start: mid, end: e2, type: h2 });
      }

      const merge = (t) => {
        const res = [];
        for (let i = 0; i < halfHours.length; i++) {
          const slot = halfHours[i];
          if (slot.type !== t) continue;
          const last = res[res.length - 1];
          if (last && last.end === slot.start) last.end = slot.end;
          else res.push({ start: slot.start, end: slot.end });
        }
        return res;
      };
      return { planned: merge('planned'), possible: merge('possible') };
    };

    const pToday = parseDtek(todayHours);
    const pTomorrow = parseDtek(tomorrowHours);

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        today: {
          date: todayStr,
          status: todayHours ? 'published' : 'unpublished',
          planned: pToday.planned,
          possible: pToday.possible
        },
        tomorrow: {
          date: tomorrowStr,
          status: tomorrowHours ? 'published' : 'unpublished',
          planned: pTomorrow.planned,
          possible: pTomorrow.possible
        }
      })
    };
  } catch (err) {
    return {
      statusCode: 500,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: 'Сбой кода: ' + err.message })
    };
  }
};

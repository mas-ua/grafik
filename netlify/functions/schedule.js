import https from 'node:https';

function httpGetJson(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept': 'application/json'
      },
      timeout: 8000
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        return resolve(httpGetJson(res.headers.location));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error('HTTP ' + res.statusCode));
      }
      let raw = '';
      res.on('data', chunk => raw += chunk);
      res.on('end', () => {
        try {
          resolve(JSON.parse(raw));
        } catch (e) {
          reject(new Error('Ошибка парсинга JSON'));
        }
      });
    });

    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Таймаут соединения'));
    });
  });
}

export async function handler(event) {
  const params = event.queryStringParameters || {};
  const region = params.region || 'kyiv-region';
  const queue = params.queue || '1.1';

  const s = String.fromCharCode(47);
  const path = ['Baskerville42', 'outage-data-ua', 'main', 'data', region + '.json'].join(s);
  const cdnPath = ['gh', 'Baskerville42', 'outage-data-ua@main', 'data', region + '.json'].join(s);
  const query = '?t=' + Date.now();

  const urls = [
    'https:' + s + s + '://githubusercontent.com' + s + path + query,
    'https:' + s + s + 'cdn.jsdelivr.net' + s + cdnPath + query
  ];

  let rawData = null;
  let errors = [];

  for (const url of urls) {
    try {
      rawData = await httpGetJson(url);
      if (rawData) break;
    } catch (e) {
      errors.push(new URL(url).hostname + ': ' + e.message);
    }
  }

  if (!rawData) {
    return {
      statusCode: 502,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: errors.join(' | ') })
    };
  }

  const parseDtekHours = (hoursObj, isEmergency) => {
    if (!hoursObj || isEmergency) return { planned: [], possible: [] };

    const halfHours = [];
    for (let h = 1; h <= 24; h++) {
      const val = hoursObj[String(h)] || 'yes';
      const start1 = String(h - 1).padStart(2, '0') + ':00';
      const mid = String(h - 1).padStart(2, '0') + ':30';
      const end2 = h === 24 ? '24:00' : String(h).padStart(2, '0') + ':00';

      let firstHalf = 'on';
      let secondHalf = 'on';

      if (val === 'no') { firstHalf = 'planned'; secondHalf = 'planned'; }
      else if (val === 'first') { firstHalf = 'planned'; }
      else if (val === 'second') { secondHalf = 'planned'; }
      else if (val === 'maybe') { firstHalf = 'possible'; secondHalf = 'possible'; }
      else if (val === 'mfirst') { firstHalf = 'possible'; }
      else if (val === 'msecond') { secondHalf = 'possible'; }

      halfHours.push({ start: start1, end: mid, type: firstHalf });
      halfHours.push({ start: mid, end: end2, type: secondHalf });
    }

    const merge = (targetType) => {
      const res = [];
      for (const slot of halfHours) {
        if (slot.type !== targetType) continue;
        const last = res[res.length - 1];
        if (last && last.end === slot.start) {
          last.end = slot.end;
        } else {
          res.push({ start: slot.start, end: slot.end });
        }
      }
      return res;
    };

    return { planned: merge('planned'), possible: merge('possible') };
  };

  const unixToKyivDate = (unixSec) => {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Kyiv',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date(Number(unixSec) * 1000));
  };

  const factData = (rawData.fact && rawData.fact.data) ? rawData.fact.data : {};
  const timestamps = Object.keys(factData).sort((a, b) => Number(a) - Number(b));

  const nowSec = Math.floor(Date.now() / 1000);
  const todayStr = unixToKyivDate(nowSec);
  const tomorrowStr = unixToKyivDate(nowSec + 86400);

  const groupKey = 'GPV' + queue;
  const attRaw = typeof rawData.attention === 'string'
    ? rawData.attention
    : ((rawData.attention && rawData.attention.text) ? rawData.attention.text : '');
  const attLower = attRaw.toLowerCase();
  const isEmergency = attLower.includes('екстрені') || attLower.includes('аварійні');

  let todayHours = null;
  let tomorrowHours = null;

  for (const ts of timestamps) {
    const dStr = unixToKyivDate(ts);
    if (dStr === todayStr && factData[ts]) todayHours = factData[ts][groupKey];
    if (dStr === tomorrowStr && factData[ts]) tomorrowHours = factData[ts][groupKey];
  }

  const parsedToday = parseDtekHours(todayHours, isEmergency);
  const parsedTomorrow = parseDtekHours(tomorrowHours, false);

  return {
    statusCode: 200,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      today: {
        date: todayStr,
        status: isEmergency ? 'emergency' : (todayHours ? 'published' : 'unpublished'),
        planned: parsedToday.planned,
        possible: parsedToday.possible
      },
      tomorrow: {
        date: tomorrowStr,
        status: tomorrowHours ? 'published' : 'unpublished',
        planned: parsedTomorrow.planned,
        possible: parsedTomorrow.possible
      }
    })
  };
}

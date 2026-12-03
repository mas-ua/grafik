export async function handler(event) {
  const { queue = '1.1' } = event.queryStringParameters || {};

  // Актуальные источники агрегатора Svitlo.live (используются в Home Assistant)
  const sources = [
    'https://githubusercontent.com',
    'https://githubusercontent.com',
    'https://svitlo.live'
  ];

  for (const url of sources) {
    try {
      const res = await fetch(`${url}?t=${Date.now()}`, {
        headers: { 'User-Agent': 'Mozilla/5.0' }
      });
      if (!res.ok) continue;

      const data = await res.json();
      
      // Проверяем, есть ли в ответе данные по нашей очереди
      const groupData = data?.groups?.[queue] || data?.data?.[queue] || data?.[queue];
      if (groupData || data?.today) {
        return {
          statusCode: 200,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data)
        };
      }
    } catch (e) {
      // Переходим к следующему источнику
    }
  }

  return {
    statusCode: 502,
    body: JSON.stringify({ error: 'Не удалось получить данные от Svitlo.live' })
  };
}

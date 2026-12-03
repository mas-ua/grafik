export async function handler(event) {
  const { region = 'kyiv-region' } = event.queryStringParameters || {};
  
  const urls = [
    `https://githubusercontent.com{region}.json`,
    `https://jsdelivr.net{region}.json`
  ];

  for (const url of urls) {
    try {
      const res = await fetch(`${url}?t=${Date.now()}`);
      if (res.ok) {
        const data = await res.json();
        return {
          statusCode: 200,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data)
        };
      }
    } catch (e) {
      // Пробуем следующий резервный URL
    }
  }

  return {
    statusCode: 502,
    body: JSON.stringify({ error: 'Все источники данных временно недоступны' })
  };
}

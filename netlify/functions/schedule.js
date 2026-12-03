export async function handler(event) {
  const { region = 'kiev', queue = '1.1' } = event.queryStringParameters || {};

  try {
    // Запрос к публичному API Yasno
    const response = await fetch('https://api.yasno.com.ua/api/v1/pages/home/schedule-turn-off-electricity');
    const data = await response.json();

    // Ищем блок с актуальным расписанием
    const scheduleComp = data.components.find(c => c.template_name === 'electricity-outages-daily-schedule');
    const regionData = scheduleComp?.dailySchedule?.[region];

    if (!regionData) {
      return { statusCode: 404, body: JSON.stringify({ error: 'Регион не найден' }) };
    }

    // Функция перевода часов (например, 12.5 -> "12:30")
    const formatTime = (num) => {
      const hours = Math.floor(num);
      const mins = Math.round((num - hours) * 60);
      return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
    };

    // Склеиваем соседние получасовые слоты в цельные периоды
    const parsePeriods = (slots, targetType) => {
      if (!Array.isArray(slots)) return [];
      const filtered = slots.filter(s => s.type === targetType);
      const periods = [];
      for (const slot of filtered) {
        const start = formatTime(slot.start);
        const end = formatTime(slot.end);
        const last = periods[periods.length - 1];
        if (last && last.end === start) {
          last.end = end;
        } else {
          periods.push({ start, end });
        }
      }
      return periods;
    };

    const todaySlots = regionData.today?.groups?.[queue] || [];
    const tomorrowSlots = regionData.tomorrow?.groups?.[queue] || [];

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        today: {
          status: todaySlots.length > 0 ? 'published' : 'unpublished',
          planned: parsePeriods(todaySlots, 'DEFINITE_OUTAGE'),
          possible: parsePeriods(todaySlots, 'POSSIBLE_OUTAGE')
        },
        tomorrow: {
          status: tomorrowSlots.length > 0 ? 'published' : 'unpublished',
          planned: parsePeriods(tomorrowSlots, 'DEFINITE_OUTAGE'),
          possible: parsePeriods(tomorrowSlots, 'POSSIBLE_OUTAGE')
        }
      })
    };
  } catch (error) {
    return { statusCode: 500, body: JSON.stringify({ error: error.message }) };
  }
}

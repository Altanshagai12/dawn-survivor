import { formatSurvivalTime } from '../ui/uiFormatters.js';

export function resultShareData(result, language = 'en', requestId = crypto.randomUUID()) {
  const mn = language === 'mn';
  const duration = formatSurvivalTime(result.survivalMs);
  const level = `${mn ? 'Түвшин' : 'Level'} ${result.level}`;
  const kills = `${result.kills} ${mn ? 'дайсан' : 'kills'}`;
  return {
    requestId, path: '/',
    text: mn
      ? `Dawn Survivor — ${duration} амьд үлдлээ! ${level} · ${kills}. Чи миний амжилтыг давж чадах уу?`
      : `Dawn Survivor — survived ${duration}! ${level} · ${kills}. Can you beat my run?`,
    card: { title: `Dawn Survivor · ${duration}`, subtitle: `${level} · ${kills}` },
  };
}

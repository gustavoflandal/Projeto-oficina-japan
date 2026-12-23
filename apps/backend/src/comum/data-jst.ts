/**
 * Data operacional em JST (RG-004 [INVIOLÁVEL]). O fuso é pedido por nome, aqui: o resultado não
 * depende do fuso do processo nem do servidor. A data é texto `AAAA-MM-DD`, sem hora — é assim que
 * ela entra e sai da coluna `date`, sem passar por um `Date`, que carrega hora e fuso.
 */
const EM_TOQUIO = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Tokyo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function hojeEmJst(agora: Date = new Date()): string {
  return EM_TOQUIO.format(agora);
}

const DATA = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `AAAA-MM-DD` de um dia que existe no calendário. O ano 0000 o PostgreSQL recusa. */
export function ehData(valor: unknown): valor is string {
  if (typeof valor !== 'string') return false;
  const partes = DATA.exec(valor);
  if (partes === null || partes[1] === '0000') return false;
  // `setUTCFullYear` porque `Date.UTC` lê os anos 0 a 99 como 1900 a 1999.
  const data = new Date(0);
  data.setUTCFullYear(Number(partes[1]), Number(partes[2]) - 1, Number(partes[3]));
  return data.toISOString().slice(0, 10) === valor;
}

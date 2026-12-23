/** Gerät und Browser in Klartext – für Rückfragen wie „auf meinem Handy ist es langsam“. Wird nur angezeigt, nie gesendet. */
export function browserName(ua: string): string {
  const v = (re: RegExp) => re.exec(ua)?.[1];
  const hit: [string, string | undefined][] = [
    ['Samsung Internet', v(/SamsungBrowser\/([\d.]+)/)],
    ['Edge', v(/Edg(?:A|iOS)?\/(\d+)/)],
    ['Firefox', v(/(?:Firefox|FxiOS)\/(\d+)/)],
    ['Chrome', v(/(?:Chrome|CriOS)\/(\d+)/)],
    ['Safari', v(/Version\/([\d.]+).*Safari/)]
  ];
  const b = hit.find(([, x]) => x);
  if (b) return `${b[0]} ${b[1]}`;
  return /iPhone|iPad/.test(ua) ? 'Safari' : 'Unbekannter Browser'; // Home-Bildschirm-App auf dem iPhone nennt keine Version
}

export function systemName(ua: string): string {
  const ios = /(iPhone|iPad).*? OS ([\d_]+)/.exec(ua);
  if (ios) return `${ios[1]}, iOS ${ios[2].replace(/_/g, '.')}`;
  if (/Android/.test(ua)) return `Android ${/Android ([\d.]+)/.exec(ua)?.[1] ?? ''}`.trim();
  return /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : 'Unbekanntes System';
}

interface UAData { getHighEntropyValues?: (h: string[]) => Promise<{ model?: string; platform?: string; platformVersion?: string }> }

export async function deviceText(): Promise<string> {
  const ua = navigator.userAgent;
  let sys = systemName(ua);
  try {
    // Chrome kürzt Android-Version und Modell in der Kennung; genau gibt es sie nur auf Nachfrage
    const x = await (navigator as { userAgentData?: UAData }).userAgentData?.getHighEntropyValues?.(['model', 'platformVersion']);
    if (x?.platform === 'Android') sys = `Android ${x.platformVersion?.split('.')[0] ?? ''}${x.model ? `, ${x.model}` : ''}`;
  } catch { /* nicht unterstützt */ }
  const app = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone;
  return `${sys} · ${browserName(ua)} · ${app ? 'als App' : 'im Browser'}`;
}

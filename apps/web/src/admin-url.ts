export function adminDashboardUrl(origin: string): string {
  const url = new URL('/admin', origin);
  if (url.protocol === 'https:') url.port = '8443';
  return url.toString();
}

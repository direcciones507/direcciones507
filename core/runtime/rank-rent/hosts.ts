// Hosts donde Rank & Rent (ADMIN y Mi Panel) debe estar disponible. cuenta.direcciones507.com
// es el host real de Mi Panel y ADMIN de Direcciones507; direcciones.lat es el de LATAM.
export const rankRentAccountHosts = ['direcciones.lat', 'direcciones507.com', 'www.direcciones507.com', 'cuenta.direcciones507.com'] as const;
export const isRankRentAccountHost = (hostname: string) => (rankRentAccountHosts as readonly string[]).includes(hostname);

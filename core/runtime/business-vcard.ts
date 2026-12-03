type BusinessContact = {
  name: string;
  phone?: string | null;
  landlinePhone?: string | null;
  url: string;
};

export function businessVCard(contact: BusinessContact): string {
  const escapeText = (text: string) => text.replaceAll('\\', '\\\\').replace(/\r\n?|\n/g, '\\n').replace(/[,;]/g, '\\$&');
  const name = escapeText(contact.name);
  const phones = [contact.phone, contact.landlinePhone].flatMap(phone => {
    const normalized = phone?.replace(/[ ().-]/g, '') ?? '';
    return /^\+?\d{5,15}$/.test(normalized) ? [normalized] : [];
  });
  const lines = ['BEGIN:VCARD', 'VERSION:3.0', 'FN:' + name, 'N:' + name + ';;;;', 'ORG:' + name,
    ...[...new Set(phones)].map(phone => 'TEL;TYPE=WORK,VOICE:' + phone), 'URL:' + escapeText(contact.url), 'END:VCARD'];
  // Fold by UTF-8 octets while preserving whole characters.
  return lines.map(line => {
    let folded = '', length = 0;
    for (const character of line) {
      const size = Buffer.byteLength(character);
      if (length + size > 75) { folded += '\r\n '; length = 1; }
      folded += character;
      length += size;
    }
    return folded;
  }).join('\r\n') + '\r\n';
}

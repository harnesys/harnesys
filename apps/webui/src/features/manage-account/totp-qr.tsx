import QRCode from 'qrcode';
import { useEffect, useState } from 'react';

export function TotpQr({ value }: { value: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void QRCode.toDataURL(value, {
      margin: 1,
      width: 180,
      color: { dark: '#111827', light: '#ffffff' },
    }).then((url) => {
      if (!cancelled) {
        setSrc(url);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [value]);
  if (!src) {
    return null;
  }
  return (
    <img
      src={src}
      alt="Authenticator QR code"
      width={180}
      height={180}
      className="rounded-md bg-white p-2"
    />
  );
}

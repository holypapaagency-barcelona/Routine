import { useEffect, useState } from 'react';

/** Телефон: вузький екран (< 768px, як брейкпоінт інтерфейсу). Там Routine і Календар показують лише «День». */
const PHONE_QUERY = '(max-width: 767px)';

export function usePhone(): boolean {
  const [phone, setPhone] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(PHONE_QUERY).matches);
  useEffect(() => {
    const mq = matchMedia(PHONE_QUERY);
    const on = () => setPhone(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return phone;
}

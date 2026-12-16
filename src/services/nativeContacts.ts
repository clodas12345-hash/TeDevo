import { registerPlugin } from '@capacitor/core';
import { IS_NATIVE_APK } from './appRuntime';
import { normalizePhone } from '../utils/phone';

interface PickContactNativeResult {
  cancelled?: boolean;
  name?: string;
  phone?: string;
  error?: string;
}

interface TeDevoContactsPlugin {
  pickContact(): Promise<PickContactNativeResult>;
}

const TeDevoNativeBridge = IS_NATIVE_APK
  ? registerPlugin<TeDevoContactsPlugin>('TeDevoNotify')
  : null;

export type ContactPickOutcome =
  | { status: 'picked'; name: string; phone: string }
  | { status: 'cancelled' }
  | { status: 'unsupported'; message: string };

/**
 * Picks a contact from the device address book:
 * 1. Native Android APK via Capacitor plugin (ACTION_PICK -> Phone.CONTENT_URI)
 * 2. Web Contact Picker API (Android Chrome / supported mobile browsers)
 * 3. Informative unsupported status when browser has no Contact Picker API
 */
export async function pickDeviceContact(): Promise<ContactPickOutcome> {
  if (IS_NATIVE_APK && TeDevoNativeBridge) {
    try {
      const res = await TeDevoNativeBridge.pickContact();
      if (res?.cancelled) {
        return { status: 'cancelled' };
      }
      if (res?.error === 'unavailable') {
        return {
          status: 'unsupported',
          message: 'Nenhum aplicativo de agenda encontrado neste aparelho.'
        };
      }
      if (res?.error) {
        return {
          status: 'unsupported',
          message: 'Não foi possível ler o contato selecionado da agenda.'
        };
      }
      const cleanPhone = normalizePhone(res?.phone || '');
      const cleanName = (res?.name || '').trim();
      if (!cleanName && !cleanPhone) {
        return { status: 'cancelled' };
      }
      return {
        status: 'picked',
        name: cleanName,
        phone: cleanPhone
      };
    } catch {
      return {
        status: 'unsupported',
        message: 'Atualize o APK para liberar a importação direta pela agenda nativa.'
      };
    }
  }

  const navAny = navigator as any;
  if (navAny?.contacts && typeof navAny.contacts.select === 'function') {
    try {
      const picked = await navAny.contacts.select(['name', 'tel'], { multiple: false });
      if (!picked || picked.length === 0) {
        return { status: 'cancelled' };
      }
      const contact = picked[0];
      const name = String(contact?.name?.[0] || '').trim();
      const phone = normalizePhone(String(contact?.tel?.[0] || ''));
      if (!name && !phone) {
        return { status: 'cancelled' };
      }
      return { status: 'picked', name, phone };
    } catch {
      return { status: 'cancelled' };
    }
  }

  return {
    status: 'unsupported',
    message:
      'Seu navegador não libera acesso direto à agenda. No APK do celular funciona normalmente, ou digite nome e telefone abaixo.'
  };
}

export interface User {
  id: string;
  name: string;
  phone: string;
  pin?: string;
  avatar?: string;
  pixKey?: string;
}

export interface ProfileUpdateRequest {
  id: string;
  targetPhone: string;
  senderPhone: string;
  proposedName?: string;
  proposedAvatar?: string;
  proposedPixKey?: string;
  note?: string;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt: string;
  respondedAt?: string;
}

export interface PhoneChangeApproval {
  phone: string;
  status: 'pending' | 'accepted' | 'rejected';
  respondedAt?: string;
}

export interface PhoneChangeRequest {
  id: string;
  userId: string;
  oldPhone: string;
  newPhone: string;
  requesterName: string;
  approvals: PhoneChangeApproval[];
  status: 'pending' | 'completed' | 'rejected';
  createdAt: string;
  completedAt?: string;
}

export interface Debt {
  id: string;
  creatorPhone: string;
  creditorPhone: string;
  debtorPhone: string;
  amount: number;
  originalAmount: number;
  description: string;
  category: string;
  date: string;
  dueDate?: string;
  status: 'pending_confirmation' | 'confirmed' | 'settled' | 'rejected';
  sharedPhones?: string[];
  installmentNumber?: number;
  totalInstallments?: number;
  parentInstallmentId?: string;
}

export interface Payment {
  id: string;
  debtId?: string;
  payerPhone: string;
  receiverPhone: string;
  amount: number;
  date: string;
  note: string;
}

export interface NotificationItem {
  id: string;
  recipientPhone: string;
  senderPhone: string;
  type:
    | 'debt_request'
    | 'debt_confirmed'
    | 'payment_received'
    | 'payment_reminder'
    | 'rejected'
    | 'profile_update_request'
    | 'profile_update_response'
    | 'phone_change_request'
    | 'phone_change_response'
    | 'apk_update';
  title: string;
  message: string;
  relatedId: string;
  actionUrl?: string;
  read: boolean;
  createdAt: string;
}

export interface ApkUpdateInfo {
  id: string;
  version: string;
  message: string;
  downloadUrl: string;
  publishedBy: string;
  publishedAt: string;
}

export const OFFICIAL_APK_FILE_ID = '1P2yZUTL6kSTm5DQPeL9NnYXHPavcYvDe';
export const OFFICIAL_APK_FOLDER_ID = '1OD5MB_Hp_HoLf4PZwlW7UPoNmW4jOd9I';
export const OFFICIAL_APK_DRIVE_URL =
  'https://drive.google.com/drive/folders/1OD5MB_Hp_HoLf4PZwlW7UPoNmW4jOd9I';
export const OFFICIAL_APK_DIRECT_DOWNLOAD_URL =
  'https://drive.google.com/uc?export=download&confirm=t&id=1P2yZUTL6kSTm5DQPeL9NnYXHPavcYvDe';

export interface AutoReminderConfig {
  creditorPhone: string;
  enabled: boolean;
  frequencyHours: number;
  includeUnconfirmed: boolean;
  onlyNearOrOverdue: boolean;
  lastRunAt?: string;
  lastSentCount?: number;
}

export interface RecurringItem {
  id: string;
  title: string;
  amount: number;
  creatorPhone: string;
  targetPhone: string;
  frequencyDays: number;
  nextDueDate: string;
  description: string;
  isInstallment?: boolean;
  totalInstallments?: number;
  installmentTotalAmount?: number;
  role?: 'i_am_debtor' | 'i_am_creditor';
}

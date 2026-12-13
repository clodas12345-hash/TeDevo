import { useState } from 'react';

interface UserAvatarProps {
  avatar?: string;
  name?: string;
  className?: string;
  textClassName?: string;
}

export function UserAvatar({
  avatar,
  name = 'Pessoa',
  className = 'w-12 h-12 rounded-2xl',
  textClassName = 'text-2xl'
}: UserAvatarProps) {
  const [imgError, setImgError] = useState(false);
  const isImage = !!avatar && (avatar.startsWith('data:image/') || avatar.startsWith('http')) && !imgError;

  return (
    <div className={`${className} overflow-hidden flex items-center justify-center shrink-0`}>
      {isImage ? (
        <img
          src={avatar}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <span className={textClassName}>{avatar || '👤'}</span>
      )}
    </div>
  );
}

export async function copyToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    textarea.style.top = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

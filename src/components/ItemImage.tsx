import { useState } from 'react';
import { Package } from 'lucide-react';

interface ItemImageProps {
  src: string | null | undefined;
  alt: string;
  className?: string;
}

export function ItemImage({ src, alt, className = 'w-full h-full object-cover' }: ItemImageProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 p-4 text-center">
        <Package className="w-7 h-7 mb-1.5 opacity-70" aria-hidden="true" />
        <span className="text-xs font-medium leading-tight line-clamp-2 max-w-[160px]">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

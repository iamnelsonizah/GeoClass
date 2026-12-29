'use client'; // Error boundaries must be Client Components

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { isMissingFileError } from '@/lib/deployReload';

/** Shown instead of a blank screen if any page crashes while rendering. */
export default function ErrorPage({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  // Safe to call twice: a reload that is already on its way isn't started again
  const [updating] = useState(
    () => typeof window !== 'undefined' && isMissingFileError(error) && !!window.__reloadForDeploy?.(),
  );

  useEffect(() => {
    console.error('GeoClass crashed:', error);
  }, [error]);

  if (updating) {
    return (
      <main className="min-h-screen w-full grid place-items-center bg-[#FFFFFF] text-[#535E57] px-5">
        <p role="status" className="text-[16px]">Loading the latest version of GeoClass…</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen w-full grid place-items-center bg-[#FFFFFF] text-[#16201B] px-5">
      <div className="max-w-[440px]">
        <p className="text-[14px] font-medium text-[#174A37]">Something went wrong</p>
        <h1 className="mt-3 font-display text-[34px] font-medium tracking-[-0.03em] leading-[1.1]">
          This view hit an unexpected error.
        </h1>
        <p className="mt-4 text-[16px] leading-[1.6] text-[#535E57]">
          Your saved analyses are stored in this browser and are not affected. Try again, or go back to the start.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => unstable_retry()}
            className="rounded-lg bg-[#16201B] hover:bg-[#33392F] text-[#FFFFFF] px-5 py-2.5 text-[15px] font-medium cursor-pointer"
          >
            Try again
          </button>
          <Link href="/" className="rounded-lg border border-[#D9DDD8] hover:border-[#B4BBB5] px-5 py-2.5 text-[15px]">
            Home
          </Link>
        </div>
        {error.digest && <p className="mt-6 font-mono text-[11px] text-[#8A938D]">Reference: {error.digest}</p>}
      </div>
    </main>
  );
}

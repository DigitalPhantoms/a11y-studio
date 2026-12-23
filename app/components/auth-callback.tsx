"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { completeSignIn, platformMode } from "../lib/platform/runtime";

export default function AuthCallback() {
  const router = useRouter();
  const [error, setError] = useState("");
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (platformMode === "local") {
      router.replace("/");
      return;
    }
    completeSignIn(window.location.href)
      .then((returnTo) => router.replace(returnTo))
      .catch((failure: unknown) => {
        setError(failure instanceof Error ? failure.message : "Signing in did not finish.");
      });
  }, [router]);

  if (error) {
    return (
      <>
        <p className="storage-alert" role="alert">
          Signing in did not finish: {error}
        </p>
        <p>
          <Link href="/settings">Go to Settings to try again</Link>
        </p>
      </>
    );
  }
  return <p role="status">Finishing sign-in…</p>;
}

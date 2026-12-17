"use client";

import React from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "16px",
          background: "#FAF8F3",
          color: "#0E1B3D",
          fontFamily: "Inter, system-ui, -apple-system, sans-serif",
        }}
      >
        <div
          style={{
            maxWidth: "420px",
            width: "100%",
            background: "#FFFFFF",
            borderRadius: "24px",
            padding: "24px",
            textAlign: "center",
            boxShadow: "0 4px 16px rgba(14, 27, 61, 0.08)",
          }}
        >
          <h1 style={{ margin: "0 0 8px", fontSize: "20px", fontWeight: 700 }}>
            Application Error
          </h1>
          <p style={{ margin: "0 0 16px", fontSize: "14px", color: "#5B6479" }}>
            A critical error occurred while rendering this page.
            {error.digest ? ` (Ref: ${error.digest})` : ""}
          </p>
          <button
            type="button"
            onClick={() => reset()}
            style={{
              background: "#FF5B1F",
              color: "#FFFFFF",
              border: "none",
              borderRadius: "9999px",
              padding: "10px 20px",
              fontSize: "14px",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Reload Application
          </button>
        </div>
      </body>
    </html>
  );
}

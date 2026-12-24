import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import * as Sentry from "@sentry/react";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import "@fontsource/barlow/400.css";
import "@fontsource/barlow/600.css";
import "@fontsource/barlow-condensed/600.css";
import "./app.css";
import { App } from "./App";

const dsn = import.meta.env.VITE_SENTRY_DSN;
if (dsn) {
  Sentry.init({
    dsn,
    // What people say at the bench, and the code that opens their sheet, stay out of error reports.
    dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
    beforeSend: (event) => {
      if (event.request?.url) event.request.url = event.request.url.split("?")[0];
      return event;
    },
    beforeBreadcrumb: (b) => (b.category === "console" || b.category === "navigation" || b.category?.startsWith("ui.") ? null : b),
  });
}

const convex = new ConvexReactClient(import.meta.env.VITE_CONVEX_URL);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Sentry.ErrorBoundary
      fallback={
        <main className="crash">
          <h1>This page stopped working</h1>
          <p>Your readings are saved. Reload to pick up where you were.</p>
          <button className="primary" onClick={() => location.reload()}>Reload</button>
        </main>
      }
    >
      <ConvexProvider client={convex}>
        <App />
      </ConvexProvider>
    </Sentry.ErrorBoundary>
  </StrictMode>,
);

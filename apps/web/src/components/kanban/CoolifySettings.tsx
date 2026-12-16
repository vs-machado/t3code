import * as Schema from "effect/Schema";
import { useRef, useState } from "react";
import { useGT } from "gt-react";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { Button } from "../ui/button";
import { field } from "./TaskSettings";

const connectionSchema = Schema.Struct({ url: Schema.String, sealed: Schema.String });
const empty = { url: "", sealed: "" };
export function useCoolify() {
  return useLocalStorage("t3:kanban:coolify:v1", empty, connectionSchema);
}
export function CoolifySettings() {
  const gt = useGT();
  const [saved, save] = useCoolify();
  const token = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState(saved.url);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState(false);
  const [allowHttp, setAllowHttp] = useState(false);
  const http = /^http:/i.test(url.trim());
  const connect = async () => {
    const bridge = window.desktopBridge?.coolify;
    if (!bridge || !token.current || working || (http && !allowHttp)) return;
    setWorking(true);
    setError(false);
    try {
      const response = await bridge({
        type: "connect",
        url: url.trim(),
        allowHttp: http && allowHttp,
        token: token.current.value,
      });
      if (response.state !== "connected") {
        setError(true);
        return;
      }
      save({ url: response.url, sealed: response.connection });
      setUrl(response.url);
    } catch {
      setError(true);
    } finally {
      if (token.current) token.current.value = "";
      setWorking(false);
    }
  };
  return (
    <fieldset disabled={working} className="grid gap-3 rounded-lg border p-4 text-sm">
      <legend className="px-1 font-medium">{gt`Coolify connection`}</legend>
      <p className="text-xs text-muted-foreground">{gt`Shared by projects on this device. Connect once with a read-only token. Connection changes take effect immediately.`}</p>
      {!window.desktopBridge?.coolify ? (
        <p>{gt`Open the updated desktop app to connect Coolify.`}</p>
      ) : saved.sealed ? (
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate">{saved.url}</span>
          <Button
            type="button"
            variant="outline"
            onClick={() => save(empty)}
          >{gt`Disconnect`}</Button>
        </div>
      ) : (
        <>
          <label className="grid gap-1">
            {gt`Instance URL`}
            <input
              type="url"
              className={field}
              value={url}
              placeholder="https://coolify.example.com"
              onChange={(e) => {
                setUrl(e.target.value);
                setAllowHttp(false);
                setError(false);
              }}
            />
          </label>
          <label className="grid gap-1">
            {gt`Read-only API token`}
            <input
              className={field}
              type="password"
              autoComplete="off"
              maxLength={2048}
              ref={token}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void connect();
                }
              }}
            />
          </label>
          {http && (
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={allowHttp}
                onChange={(e) => setAllowHttp(e.target.checked)}
              />
              <span>{gt`Allow HTTP for this address. The API token will travel over the network without encryption.`}</span>
            </label>
          )}
          <Button
            type="button"
            disabled={http && !allowHttp}
            variant="outline"
            onClick={() => void connect()}
          >
            {working ? gt`Verifying...` : gt`Test and connect`}
          </Button>
          {error && (
            <p
              role="alert"
              className="text-destructive"
            >{gt`Connection failed. Check the URL, token, API access and IP allowlist.`}</p>
          )}
        </>
      )}
    </fieldset>
  );
}

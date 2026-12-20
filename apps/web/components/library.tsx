import { useState } from "react";
import { Plus, Pencil } from "lucide-react";
import { engines, type Floor, type Template } from "@workfloor/shared";
import { api } from "@/lib/live";
import { useQuery } from "@/lib/query";
import { onlineCaps } from "./headquarters";
import { Customize } from "./manage";
import { Avatar } from "./office";
import { Button } from "./ui/button";
import { Dialog, DialogContent } from "./ui/dialog";

export function Library({ floor }: { floor: Floor }) {
  const [version, refresh] = useState(0);
  const [editing, edit] = useState<Template>();
  const { data, error } = useQuery<Template[]>("templates", version);
  return (
    <>
      <div className="heading">
        <div>
          <h1>Worker library</h1>
          <small>Reusable roles and configurations. Add a copy inside any project HQ.</small>
        </div>
        <Button
          onClick={() =>
            edit({
              id: "",
              profile: {
                role: "",
                displayName: "",
                instructions: "",
                avatar: 0,
                engine: "local",
                model: null,
              },
            })
          }
        >
          <Plus />
          New template
        </Button>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="shelves">
        {data?.map((t) => (
          <button className="card hq-row" key={t.id} onClick={() => edit(t)}>
            <Avatar index={t.profile.avatar} size={46} />
            <span>
              <strong>{t.profile.role}</strong>
              <small>
                {t.profile.displayName} · {engines[t.profile.engine]} {t.profile.model}
              </small>
            </span>
            <Pencil size={17} />
          </button>
        ))}
      </div>
      <Dialog
        open={!!editing}
        onOpenChange={(open) => {
          if (!open) edit(undefined);
        }}
      >
        <DialogContent>
          {editing && (
            <Customize
              template
              defaults={editing.profile}
              capabilities={onlineCaps(floor)}
              save={async (profile) => {
                await api(
                  "templates" + (editing.id ? "/" + editing.id : ""),
                  profile,
                  editing.id ? "PATCH" : "POST",
                );
                edit(undefined);
                refresh((v) => v + 1);
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

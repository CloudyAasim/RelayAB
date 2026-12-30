"use client";

import { useState } from "react";
import { Modal, ModalBody, ModalContent, ModalHeader, ModalTitle } from "@/components/ui/Modal";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import type { UserGroup } from "@/lib/db/types";

/** The sentinel for "explicitly no group"; the empty string means "use the default". */
const NO_GROUP = "__none__";

export function CreateUserButton({
  groups,
  defaultGroupId,
}: {
  groups: UserGroup[];
  defaultGroupId: string | null;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"user" | "admin">("user");
  const [groupChoice, setGroupChoice] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [generatedPassword, setGeneratedPassword] = useState<string | null>(null);

  const defaultGroupName = defaultGroupId
    ? groups.find((group) => group.id === defaultGroupId)?.name
    : undefined;

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username,
          displayName,
          ...(password ? { password } : {}),
          role,
          // Omitting `groupId` lets the server apply the default group; the
          // sentinel detaches; an id names the group explicitly.
          ...(groupChoice === ""
            ? {}
            : { groupId: groupChoice === NO_GROUP ? null : groupChoice }),
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | {
            ok: boolean;
            data?: { generatedPassword?: string };
            error?: { code?: string; message?: string };
          }
        | null;
      if (!data?.ok) {
        setError(
          apiErrorMessage(t, data?.error?.code, data?.error?.message ?? t("common.failed")),
        );
        return;
      }
      if (data.data?.generatedPassword) {
        setGeneratedPassword(data.data.generatedPassword);
        return;
      }
      setOpen(false);
      window.location.reload();
    } catch {
      setError(t("common.networkError"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <Button onClick={() => setOpen(true)}>{t("admin.users.create")}</Button>
      <Modal open={open} onOpenChange={(o) => { if (!o) (() => {
          setOpen(false);
          if (generatedPassword) window.location.reload();
        })(); }}>
        <ModalContent>
          <ModalHeader>
            <ModalTitle>{
          generatedPassword
            ? t("admin.users.create.passwordGenerated")
            : t("admin.users.create")
        }</ModalTitle>
          </ModalHeader>
          <ModalBody>
            {generatedPassword ? (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">{username}</p>
                <div className="rounded-md border border-warning/30 bg-warning/10 p-3 font-mono text-sm break-all select-all">
                  {generatedPassword}
                </div>
                <p className="text-xs text-muted-foreground">
                  {t("admin.users.action.passwordResetHint")}
                </p>
                <div className="flex justify-end pt-2">
                  <Button
                    onClick={() => {
                      setOpen(false);
                      setGeneratedPassword(null);
                      window.location.reload();
                    }}
                  >
                    {t("common.close")}
                  </Button>
                </div>
              </div>
            ) : (
            <form onSubmit={onSubmit} className="space-y-4">
              <Input
                label={t("admin.users.create.username")}
                required value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
              <Input
                label={t("admin.users.create.displayName")}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
              <Input
                label={t("admin.users.create.password")}
                hint={t("admin.users.create.passwordOptional")}
                type="password" value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <div>
                <label className="block text-sm font-medium text-foreground">
                  {t("admin.users.create.role")}
                </label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as "user" | "admin")}
                  className="mt-1 block w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                >
                  <option value="user">{t("admin.users.role.user")}</option>
                  <option value="admin">{t("admin.users.role.admin")}</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-foreground">
                  {t("admin.users.create.group")}
                </label>
                <select
                  value={groupChoice}
                  onChange={(e) => setGroupChoice(e.target.value)}
                  className="mt-1 block w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                >
                  <option value="">
                    {defaultGroupName
                      ? t("admin.users.create.groupDefaultNamed", { name: defaultGroupName })
                      : t("admin.users.create.groupDefault")}
                  </option>
                  <option value={NO_GROUP}>{t("admin.users.create.groupNone")}</option>
                  {groups.map((group) => (
                    <option key={group.id} value={group.id}>
                      {group.name}
                    </option>
                  ))}
                </select>
              </div>
              {error && <p className="text-sm text-destructive">{error}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                  {t("common.cancel")}
                </Button>
                <Button type="submit" loading={loading}>
                  {t("admin.users.create.submit")}
                </Button>
              </div>
            </form>
            )}
          </ModalBody>
        </ModalContent>
      </Modal>
    </>
  );
}

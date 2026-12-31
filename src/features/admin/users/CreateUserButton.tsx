"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy } from "lucide-react";
import { FormStatus } from "@/components/ui/FormStatus";
import { Modal, ModalBody, ModalContent, ModalHeader, ModalTitle } from "@/components/ui/Modal";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { ApiClientError } from "@/lib/client/api";
import { adminApi } from "@/features/admin/api";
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
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(false);
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"user" | "admin">("user");
  const [groupChoice, setGroupChoice] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]> | null>(null);
  const [loading, setLoading] = useState(false);
  const [generatedPassword, setGeneratedPassword] = useState<string | null>(null);

  const defaultGroupName = defaultGroupId
    ? groups.find((group) => group.id === defaultGroupId)?.name
    : undefined;

  function fieldError(field: string): string | undefined {
    return fieldErrors?.[field]?.[0];
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setFieldErrors(null);
    setLoading(true);
    try {
      const data = await adminApi.users.create({
        username,
        displayName,
        ...(password ? { password } : {}),
        role,
        // Omitting `groupId` lets the server apply the default group; the
        // sentinel detaches; an id names the group explicitly.
        ...(groupChoice === ""
          ? {}
          : { groupId: groupChoice === NO_GROUP ? null : groupChoice }),
      });
      if (data.generatedPassword) {
        setGeneratedPassword(data.generatedPassword);
        return;
      }
      setOpen(false);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(apiErrorMessage(t, err.code, err.message));
        setFieldErrors(err.fieldErrors ?? null);
      } else {
        setError(t("common.networkError"));
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <Button onClick={() => setOpen(true)}>{t("admin.users.create")}</Button>
      <Modal
        open={open}
        onOpenChange={(o) => {
          // Never drop a one-time password (or an in-flight create) on an
          // accidental overlay/Escape close; only the explicit close clears it.
          if (!o) {
            if (generatedPassword || loading) return;
            setOpen(false);
          }
        }}
      >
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
                <div className="relative rounded-md border border-warning/30 bg-warning/10 p-3 pr-12 font-mono text-sm break-all select-all">
                  {generatedPassword}
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(generatedPassword);
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1500);
                      } catch {
                        /* clipboard unavailable: the password stays selectable */
                      }
                    }}
                    aria-label={t("common.copy")}
                    className="absolute right-2 top-2 inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  >
                    {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
                  </button>
                </div>
                <p className="text-xs text-muted-foreground">
                  {t("admin.users.action.passwordResetHint")}
                </p>
                <div className="flex justify-end pt-2">
                  <Button
                    onClick={() => {
                      setOpen(false);
                      setGeneratedPassword(null);
                      router.refresh();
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
                error={fieldError("username")}
                onChange={(e) => setUsername(e.target.value)}
              />
              <Input
                label={t("admin.users.create.displayName")}
                value={displayName}
                error={fieldError("displayName")}
                onChange={(e) => setDisplayName(e.target.value)}
              />
              <Input
                label={t("admin.users.create.password")}
                hint={t("admin.users.create.passwordOptional")}
                type="password" value={password}
                error={fieldError("password")}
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
                {fieldError("role") && <p className="text-xs text-destructive">{fieldError("role")}</p>}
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
                {fieldError("groupId") && <p className="text-xs text-destructive">{fieldError("groupId")}</p>}
              </div>
              <FormStatus error={error} />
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

"use client";

import { Check, Pencil, Pin, Trash2, X } from "lucide-react";
import { useMemo, useState } from "react";

import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import type { CopilotConversation } from "@/lib/copilot/types";
import { groupConversationsByDate } from "@/lib/research/conversationHistoryStore";

export function ConversationHistory({
  conversations,
  activeId,
  onSelect,
  onNew,
  onPin,
  onRename,
  onDelete,
}: {
  conversations: CopilotConversation[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  onPin?: (id: string) => void;
  onRename?: (id: string, title: string) => void;
  onDelete?: (id: string) => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");

  const groups = useMemo(
    () => groupConversationsByDate(conversations),
    [conversations],
  );

  function startRename(conversation: CopilotConversation) {
    setEditingId(conversation.id);
    setDraftTitle(conversation.title);
  }

  function commitRename(id: string) {
    const trimmed = draftTitle.trim();
    if (trimmed && onRename) {
      onRename(id, trimmed);
    }
    setEditingId(null);
    setDraftTitle("");
  }

  return (
    <Card>
      <CardHeader
        title="Conversation History"
        description="Grouped by date"
        action={
          <button
            type="button"
            onClick={onNew}
            className="rounded-md border border-[var(--border)] px-2 py-1 text-xs font-medium hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            New
          </button>
        }
      />
      <CardBody>
        {conversations.length === 0 ? (
          <p className="text-sm text-[var(--muted)]">No conversations yet.</p>
        ) : (
          <div className="space-y-3" aria-label="Conversation history">
            {groups.map((group) => (
              <div key={group.key}>
                <p className="mb-1 px-1 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                  {group.label}
                </p>
                <ul className="space-y-1">
                  {group.items.map((conversation) => {
                    const active = conversation.id === activeId;
                    const isEditing = editingId === conversation.id;

                    return (
                      <li
                        key={conversation.id}
                        className={`group rounded-lg transition-colors ${
                          active
                            ? "bg-[var(--accent-soft)]"
                            : "hover:bg-[var(--surface-2)]"
                        }`}
                      >
                        {isEditing ? (
                          <div className="flex items-center gap-1 p-1.5">
                            <input
                              type="text"
                              value={draftTitle}
                              onChange={(e) => setDraftTitle(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  commitRename(conversation.id);
                                } else if (e.key === "Escape") {
                                  setEditingId(null);
                                  setDraftTitle("");
                                }
                              }}
                              aria-label="Rename conversation title"
                              autoFocus
                              className="min-w-0 flex-1 rounded border border-[var(--accent)] bg-[var(--surface)] px-2 py-1 text-xs text-[var(--fg)] focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => commitRename(conversation.id)}
                              aria-label="Save conversation title"
                              className="inline-flex size-6 items-center justify-center rounded text-[var(--accent)] hover:bg-[var(--surface)]"
                            >
                              <Check className="size-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(null);
                                setDraftTitle("");
                              }}
                              aria-label="Cancel rename"
                              className="inline-flex size-6 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface)]"
                            >
                              <X className="size-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-start gap-1">
                            <button
                              type="button"
                              onClick={() => onSelect(conversation.id)}
                              aria-current={active ? "true" : undefined}
                              className={`min-w-0 flex-1 rounded-md px-2.5 py-2 text-left text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                                active
                                  ? "font-medium text-[var(--accent)]"
                                  : "text-[var(--muted)] hover:text-[var(--fg)]"
                              }`}
                            >
                              <span className="line-clamp-2">
                                {conversation.title}
                              </span>
                              <span className="mt-0.5 block font-mono text-[10px] opacity-80">
                                {new Date(
                                  conversation.updatedAt,
                                ).toLocaleString()}
                              </span>
                            </button>

                            {onPin || onRename || onDelete ? (
                              <div className="flex shrink-0 items-center gap-0.5 pr-1 pt-1.5 opacity-80 transition-opacity group-hover:opacity-100">
                                {onPin ? (
                                  <button
                                    type="button"
                                    onClick={() => onPin(conversation.id)}
                                    aria-label={
                                      conversation.pinned
                                        ? `Unpin ${conversation.title}`
                                        : `Pin ${conversation.title}`
                                    }
                                    title={
                                      conversation.pinned ? "Unpin" : "Pin"
                                    }
                                    className={`inline-flex size-6 items-center justify-center rounded transition-colors hover:bg-[var(--surface)] ${
                                      conversation.pinned
                                        ? "text-[var(--dsp-gold-text)]"
                                        : "text-[var(--muted)] hover:text-[var(--fg)]"
                                    }`}
                                  >
                                    <Pin
                                      className="size-3"
                                      aria-hidden="true"
                                    />
                                  </button>
                                ) : null}
                                {onRename ? (
                                  <button
                                    type="button"
                                    onClick={() => startRename(conversation)}
                                    aria-label={`Rename ${conversation.title}`}
                                    title="Rename"
                                    className="inline-flex size-6 items-center justify-center rounded text-[var(--muted)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--fg)]"
                                  >
                                    <Pencil
                                      className="size-3"
                                      aria-hidden="true"
                                    />
                                  </button>
                                ) : null}
                                {onDelete ? (
                                  <button
                                    type="button"
                                    onClick={() => onDelete(conversation.id)}
                                    aria-label={`Delete ${conversation.title}`}
                                    title="Delete"
                                    className="inline-flex size-6 items-center justify-center rounded text-[var(--muted)] transition-colors hover:bg-[var(--danger-bg)] hover:text-[var(--danger-fg)]"
                                  >
                                    <Trash2
                                      className="size-3"
                                      aria-hidden="true"
                                    />
                                  </button>
                                ) : null}
                              </div>
                            ) : null}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}
      </CardBody>
    </Card>
  );
}

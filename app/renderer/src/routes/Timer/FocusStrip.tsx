import React, { useState } from "react";
import styled from "styled-components/macro";
import { useAppSelector } from "hooks/storeHooks";
import { ratings, useFocusSession } from "focus/session";

/** Under the clock: what this pomodoro is for, and how the last one went. */
const FocusStrip: React.FC = () => {
  const prefs = useAppSelector((s) => s.settings.focus);
  const { intention, isFocus, setIntention, toRate, rate, dismiss } =
    useFocusSession(prefs.askRating);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState(false);

  if (toRate) {
    return (
      <StyledStrip>
        <span>
          How did {toRate.intention ? `“${toRate.intention}”` : "it"}{" "}
          go?
        </span>
        <div className="buttons">
          {ratings.map((r) => (
            <button
              key={r.value}
              title={r.label}
              onClick={() => rate(toRate.id, r.value)}
            >
              {r.emoji}
            </button>
          ))}
          <button className="skip" title="Skip" onClick={dismiss}>
            ✕
          </button>
        </div>
      </StyledStrip>
    );
  }

  if (!prefs.askIntention || !isFocus) return null;

  if (intention && !editing) {
    return (
      <StyledStrip>
        <button
          className="intention"
          title="Change what this pomodoro is for"
          onClick={() => {
            setDraft(intention);
            setEditing(true);
          }}
        >
          🎯 {intention}
        </button>
      </StyledStrip>
    );
  }

  return (
    <StyledStrip
      as="form"
      onSubmit={(e: React.FormEvent) => {
        e.preventDefault();
        setIntention(draft);
        setEditing(false);
      }}
    >
      <input
        type="text"
        placeholder="What's this pomodoro for?"
        value={draft}
        maxLength={200}
        onChange={(e) => setDraft(e.target.value)}
      />
    </StyledStrip>
  );
};

const StyledStrip = styled.div`
  width: 100%;
  min-height: 3.2rem;
  padding: 0 2rem;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 1rem;
  font-size: 1.25rem;
  color: var(--color-body-text);

  input {
    width: 100%;
    padding: 0.6rem 1rem;
    font-size: 1.25rem;
    text-align: center;
    color: var(--color-heading-text);
    border-radius: 0.4rem;
    border: 1px solid var(--color-border-input-secondary);
    background: var(--color-bg-input);

    &:focus {
      outline: 1px solid var(--color-primary);
    }
  }

  .intention {
    max-width: 100%;
    border: 0;
    background: none;
    font-size: 1.3rem;
    color: var(--color-heading-text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    cursor: pointer;
  }

  .buttons {
    display: flex;
    gap: 0.2rem;
  }
  .buttons button {
    border: 0;
    background: none;
    font-size: 1.8rem;
    padding: 0.2rem;
    cursor: pointer;
    border-radius: 0.4rem;
  }
  .buttons button:hover {
    background: var(--color-bg-secondary);
  }
  .buttons .skip {
    font-size: 1.2rem;
    color: var(--color-disabled-text);
  }
`;

export default React.memo(FocusStrip);

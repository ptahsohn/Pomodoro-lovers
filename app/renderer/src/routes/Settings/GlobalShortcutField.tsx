import React, { useState } from "react";
import styled from "styled-components/macro";
import { StyledShortcutName, StyledShortcutWrapper } from "styles";
import { formatShortcut, recordShortcut } from "shortcuts/keys";

type Props = {
  id: string;
  label: string;
  keys: string;
  problem?: string;
  onChange: (keys: string) => void;
};

const StyledKeyButton = styled.button`
  min-width: 7rem;
  max-width: 15rem;
  padding: 0.4rem 0.8rem;
  text-align: center;
  border: none;
  border-radius: 0.3rem;
  background-color: var(--color-bg-secondary);

  &:focus {
    outline: 1px solid var(--color-primary);
  }

  cursor: pointer;
  text-transform: none;
  font-variant-numeric: tabular-nums;
  color: var(--color-heading-text);

  &.recording {
    color: var(--color-primary);
    outline: 1px solid var(--color-primary);
  }
`;

const StyledHint = styled.p`
  margin: -0.4rem 0 0.8rem;
  font-size: 1.1rem;
  color: var(--color-body-text);

  &.problem {
    color: var(--color-pink);
  }
`;

/** One system-wide shortcut: click, then press the new keys. */
const GlobalShortcutField: React.FC<Props> = ({
  id,
  label,
  keys,
  problem,
  onChange,
}) => {
  const [recording, setRecording] = useState(false);
  const [hint, setHint] = useState<string | null>(null);

  const stop = () => {
    setRecording(false);
    setHint(null);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (!recording) {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        setRecording(true);
      }
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (["Shift", "Control", "Alt", "Meta"].includes(e.key)) return;

    const result = recordShortcut(e.nativeEvent);
    switch (result.kind) {
      case "set":
        onChange(result.keys);
        stop();
        break;
      case "clear":
        onChange("");
        stop();
        break;
      case "cancel":
        stop();
        break;
      case "incomplete":
        setHint(result.hint);
        break;
    }
  };

  return (
    <>
      <StyledShortcutWrapper>
        <StyledShortcutName htmlFor={id}>{label}</StyledShortcutName>
        <StyledKeyButton
          id={id}
          type="button"
          className={recording ? "recording" : undefined}
          onClick={() => setRecording((r) => !r)}
          onKeyDown={onKeyDown}
          onBlur={stop}
          title="Click, then press the new keys. Delete turns it off; Esc cancels."
        >
          {recording ? "Press keys…" : formatShortcut(keys)}
        </StyledKeyButton>
      </StyledShortcutWrapper>
      {recording && hint && <StyledHint>{hint}</StyledHint>}
      {!recording && problem && (
        <StyledHint className="problem">{problem}</StyledHint>
      )}
    </>
  );
};

export default React.memo(GlobalShortcutField);

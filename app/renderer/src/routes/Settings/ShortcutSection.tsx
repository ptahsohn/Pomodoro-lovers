import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components/macro";
import SettingSection from "./SettingSection";
import GlobalShortcutField from "./GlobalShortcutField";
import { Shortcut } from "components";
import { useAppDispatch, useAppSelector } from "hooks/storeHooks";
import { resetGlobalShortcuts, setGlobalShortcut } from "store";
import { findDuplicates, shortcutActions } from "shortcuts/keys";
import {
  getShortcutProblems,
  onShortcutProblems,
} from "shortcuts/sync";

const StyledNote = styled.p`
  margin: 0.4rem 0 0.4rem;
  font-size: 1.2rem;
  color: var(--color-body-text);
`;

const StyledResetLink = styled.button`
  margin-top: 1rem;
  padding: 0;
  border: 0;
  background: none;
  font-size: 1.2rem;
  color: var(--color-primary);
  cursor: pointer;
`;

const ShortcutSection: React.FC = () => {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const shortcuts = useAppSelector(
    (state) => state.settings.globalShortcuts
  );
  const [problems, setProblems] = useState(getShortcutProblems);
  useEffect(() => onShortcutProblems(setProblems), []);
  const duplicates = findDuplicates(shortcuts);

  return (
    <>
      <SettingSection heading={t("shortcuts.localHeading")}>
        <Shortcut
          name={t("shortcuts.escapeFormPopup")}
          shortcutKey={t("shortcuts.pressEsc")}
          id="escape-form-popup"
        />
        <Shortcut
          name={t("shortcuts.toggleTheme")}
          shortcutKey="Alt + Shift + T"
          id="toggle-themes"
        />
        <Shortcut
          name={t("shortcuts.cutText")}
          shortcutKey="Cmd/Ctrl + X"
          id="cut-text"
        />
        <Shortcut
          name={t("shortcuts.copyText")}
          shortcutKey="Cmd/Ctrl + C"
          id="copy-text"
        />
        <Shortcut
          name={t("shortcuts.pasteText")}
          shortcutKey="Cmd/Ctrl + V"
          id="paste-text"
        />
        <Shortcut
          name={t("shortcuts.selectAllText")}
          shortcutKey="Cmd/Ctrl + A"
          id="select-all-text"
        />
        <Shortcut
          name={t("shortcuts.undoAction")}
          shortcutKey="Cmd/Ctrl + Z"
          id="undo-action"
        />
        <Shortcut
          name={t("shortcuts.redoAction")}
          shortcutKey="Cmd/Ctrl + Shift + Z"
          id="redo-action"
        />
      </SettingSection>
      <SettingSection heading={t("shortcuts.globalHeading")}>
        <StyledNote>
          These work from any app. Click one, then press the new keys.
        </StyledNote>
        {shortcutActions.map(({ action, label }) => (
          <GlobalShortcutField
            key={action}
            id={`global-${action}`}
            label={label}
            keys={shortcuts[action]}
            problem={
              duplicates.has(action)
                ? "Already used above"
                : problems.find((p) => p.action === action)?.message
            }
            onChange={(keys) =>
              dispatch(setGlobalShortcut({ action, keys }))
            }
          />
        ))}
        <StyledResetLink
          type="button"
          onClick={() => dispatch(resetGlobalShortcuts())}
        >
          Restore default shortcuts
        </StyledResetLink>
      </SettingSection>
    </>
  );
};

export default ShortcutSection;

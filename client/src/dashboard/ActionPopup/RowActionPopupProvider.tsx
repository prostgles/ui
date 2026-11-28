import React, {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
} from "react";
import { RowActionPopup, type RowActionPopupProps } from "./RowActionPopup";

const RowActionPopupContext = createContext<
  ((props: Omit<RowActionPopupProps, "onClose">) => void) | undefined
>(undefined);

export const RowActionPopupProvider = ({
  children,
}: {
  children: React.ReactNode;
}) => {
  const nextPopupId = useRef(0);
  const [popups, setPopups] = useState<
    (Omit<RowActionPopupProps, "onClose"> & { id: number })[]
  >([]);
  const openPopup = useCallback(
    (props: Omit<RowActionPopupProps, "onClose">) => {
      const popup = { ...props, id: nextPopupId.current++ };
      setPopups((popups) => [...popups, popup]);
    },
    [],
  );
  return (
    <RowActionPopupContext.Provider value={openPopup}>
      {children}
      {popups.map((popup) => (
        <RowActionPopup
          key={popup.id}
          {...popup}
          onClose={() =>
            setPopups((popups) => popups.filter(({ id }) => id !== popup.id))
          }
        />
      ))}
    </RowActionPopupContext.Provider>
  );
};

export const useOpenRowActionPopup = () => {
  const openPopup = useContext(RowActionPopupContext);
  if (!openPopup) {
    throw new Error("useOpenRowActionPopup requires a RowActionPopupProvider");
  }
  return openPopup;
};

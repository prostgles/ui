import React, {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useLocation } from "react-router";

type RenderRowPopup = (onClose: VoidFunction) => React.ReactElement;
const RowPopupContext = createContext<
  ((render: RenderRowPopup) => void) | undefined
>(undefined);

export const RowPopupProvider = ({
  children,
}: {
  children: React.ReactNode;
}) => {
  const location = useLocation();
  const activeLocation = useRef(location);
  const nextPopupId = useRef(0);
  const [popups, setPopups] = useState<
    { id: number; element: React.ReactElement }[]
  >([]);
  useLayoutEffect(() => {
    if (activeLocation.current === location) return;
    activeLocation.current = location;
    setPopups([]);
  }, [location]);
  const openPopup = useCallback(
    (render: RenderRowPopup) => {
      /* A row lookup can finish after the user leaves the page. */
      if (activeLocation.current !== location) return;
      const id = nextPopupId.current++;
      const element = render(() =>
        setPopups((popups) => popups.filter((popup) => popup.id !== id)),
      );
      setPopups((popups) => [...popups, { id, element }]);
    },
    [location],
  );
  return (
    <RowPopupContext.Provider value={openPopup}>
      {children}
      {popups.map(({ id, element }) => (
        <React.Fragment key={id}>{element}</React.Fragment>
      ))}
    </RowPopupContext.Provider>
  );
};

export const useOpenRowPopup = () => {
  const openPopup = useContext(RowPopupContext);
  if (!openPopup) {
    throw new Error("useOpenRowPopup requires a RowPopupProvider");
  }
  return openPopup;
};

import React from "react";
import Loading from "./Loader/Loading";

export const lazyComponent = <Props extends object>(
  load: () => Promise<React.FC<Props>>,
) => {
  const Component = React.lazy(async () => ({ default: await load() }));
  return (props: React.Attributes & React.ComponentProps<typeof Component>) => (
    <React.Suspense fallback={<Loading />}>
      <Component {...props} />
    </React.Suspense>
  );
};

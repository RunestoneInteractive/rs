import { MantineProvider } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { render, RenderOptions, RenderResult } from "@testing-library/react";
import React from "react";

import { AccessibleNotifications } from "@/components/ui/AccessibleNotifications";
import { mantineCssVariablesResolver, mantineTheme } from "@/theme/mantineTheme";

const Wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <MantineProvider
    theme={mantineTheme}
    cssVariablesResolver={mantineCssVariablesResolver}
    defaultColorScheme="light"
    env="test"
  >
    <ModalsProvider>
      <AccessibleNotifications />
      {children}
    </ModalsProvider>
  </MantineProvider>
);

export const renderWithMantine = (
  ui: React.ReactElement,
  options?: Omit<RenderOptions, "wrapper">
): RenderResult => render(ui, { wrapper: Wrapper, ...options });

export * from "@testing-library/react";

import { Compass } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "../components/ui/button";
import { EmptyState } from "../components/ui/empty-state";
import { useDocumentTitle } from "../hooks/use-debounced-value";

export function NotFoundPage() {
  useDocumentTitle("Page not found");
  return (
    <div className="mx-auto mt-10 max-w-xl">
      <EmptyState
        icon={Compass}
        title="This page took a wrong turn"
        description="The address does not match anything in DevPad. Head back to your projects and pick up where you left off."
        action={
          <Button variant="primary" asChild>
            <Link to="/">Back to projects</Link>
          </Button>
        }
      />
    </div>
  );
}

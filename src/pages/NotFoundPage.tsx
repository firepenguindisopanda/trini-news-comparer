import { ButtonLink } from "../components/Button";
import Page from "../components/Page";

export default function NotFoundPage() {
  return (
    <Page title="Page not found" intro="The address may be mistyped, or the page may have moved.">
      <ButtonLink to="/">Go to Today</ButtonLink>
    </Page>
  );
}

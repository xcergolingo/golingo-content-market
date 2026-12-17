# Marketplace backend

- `catalog.py` returns up to 100 listings. Each listing includes a bounded first-lesson text sample and translation.
- `cover.py` issues short-lived URLs for catalog cover images.
- `fulfillment.py` creates hosted Checkout sessions and verifies payment with Stripe on demand. Stripe metadata binds each session to the course keys and server-calculated prices. The receipt link includes a random key in its fragment.

Each production Lambda package contains the corresponding handler as `lambda_function.py`. The catalog and fulfillment packages also include `courses.py`. The fulfillment role reads the existing course table and the Stripe key at `/golingo/content-market/stripe-key` in AWS Systems Manager Parameter Store.

Course and media upload routes require AWS IAM authorization. The legacy browser admin made unsigned requests. Authorized publishers can invoke the existing upload Lambdas with their AWS credentials. The prior checkout stored course selections in the buyer's browser. Direct buyers with receipts from that checkout to support so staff can verify what to deliver.

Run the fulfillment tests from the repository root.

```sh
python3 -B -m unittest discover -s backend -v
```

"""Permit public previews of course cover images only."""

import boto3

TABLE = "golingo-content-market-upload-metadata"
table = boto3.resource("dynamodb").Table(TABLE)
s3 = boto3.client("s3")


def lambda_handler(event, context):
    course_id = event.get("course_id")
    if not isinstance(course_id, str) or not course_id.strip() or len(course_id) > 500:
        return {"statusCode": 400, "body": {"error": "course_id_required"}}

    item = table.get_item(Key={"course_id": course_id}).get("Item", {})
    image = item.get("image")
    if not image:
        return {"statusCode": 200, "body": {}}
    url = s3.generate_presigned_url("get_object", Params={"Bucket": TABLE, "Key": image}, ExpiresIn=600)
    return {"statusCode": 200, "body": {"image_url": url}}

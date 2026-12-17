"""Public catalog. Course files are read on the server to prepare samples."""

import boto3
from boto3.dynamodb.conditions import Attr

from courses import TABLE_NAME, listing

table = boto3.resource("dynamodb").Table(TABLE_NAME)
CATALOG_LIMIT = 100


def lambda_handler(event, context):
    options = {"Limit": CATALOG_LIMIT}
    if isinstance(event.get("course_name"), str) and event["course_name"]:
        options["FilterExpression"] = Attr("course_name").eq(event["course_name"])

    summaries = []
    while len(summaries) < CATALOG_LIMIT:
        response = table.scan(**options)
        summaries.extend(listing(course) for course in response.get("Items", []))
        if not response.get("LastEvaluatedKey"):
            break
        options["ExclusiveStartKey"] = response["LastEvaluatedKey"]
    return {"statusCode": 200, "body": summaries[:CATALOG_LIMIT]}

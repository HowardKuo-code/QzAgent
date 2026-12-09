// DynamoDB client. Talks to DynamoDB Local when DYNAMO_ENDPOINT is set,
// otherwise to real DynamoDB using the Lambda's own credentials and region.
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";

export const TABLE = process.env.TABLE_NAME || "VocabStudy";

const endpoint = process.env.DYNAMO_ENDPOINT;

export const raw = new DynamoDBClient(
  endpoint
    ? {
        endpoint,
        region: process.env.AWS_REGION || "local",
        // DynamoDB Local accepts any credentials; it only needs some.
        credentials: { accessKeyId: "local", secretAccessKey: "local" },
      }
    : {}
);

export const doc = DynamoDBDocumentClient.from(raw, {
  marshallOptions: { removeUndefinedValues: true },
});

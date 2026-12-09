// Creates the table in DynamoDB Local if it doesn't exist yet.
// Returns false when DynamoDB Local cannot be reached.
import { DescribeTableCommand, CreateTableCommand } from "@aws-sdk/client-dynamodb";
import { tableDefinition } from "./tableDef.js";

export async function ensureTable(raw, TABLE) {
  try {
    await raw.send(new DescribeTableCommand({ TableName: TABLE }));
    console.log(`Table ${TABLE} found.`);
    return true;
  } catch (err) {
    if (err.name === "ResourceNotFoundException") {
      await raw.send(new CreateTableCommand(tableDefinition(TABLE)));
      console.log(`Table ${TABLE} created.`);
      return true;
    }
    console.warn(
      `⚠ Cannot reach DynamoDB Local at ${process.env.DYNAMO_ENDPOINT} (${err.name}).\n` +
        `  Start it in another window with: npm run db`
    );
    return false;
  }
}
